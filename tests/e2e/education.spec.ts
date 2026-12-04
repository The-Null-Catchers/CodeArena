import { expect, test, type Page } from "@playwright/test";
import { limitedFetch } from "../integration/http.js";

const api = process.env.API_URL || "http://localhost:4000";
// Leave the browser trace disabled for this scenario because request headers,
// tokens and sign-in form values would be recorded. Capture result views only.
test.use({ trace: "off" });

async function call(path: string, status: number, token?: string, data?: unknown) {
  const response = await limitedFetch(api + path, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
    // The integration suite and Chromium share the real one-minute IP budget.
    signal: AbortSignal.timeout(130000),
  }, "ip-rate-limit");
  expect(response.status, path).toBe(status);
  return response.json();
}

async function account(role: string) {
  const email = `education-${role}-${crypto.randomUUID()}@example.com`;
  const password = `Synthetic-${crypto.randomUUID()}`;
  const { accessToken } = await call("/v1/auth/register", 201, undefined, { email, password });
  return { email, password, accessToken: accessToken as string };
}

async function signIn(page: Page, credentials: Awaited<ReturnType<typeof account>>) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  const submit = page.getByRole("button", { name: "Sign in", exact: true });
  for (let attempt = 0; ; attempt++) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && r.url() === api + "/v1/auth/login"),
      submit.click(),
    ]);
    if (response.status() !== 429 || attempt >= 1) {
      expect(response.status()).toBe(200);
      break;
    }
    const data = await response.json();
    const retry = Number(response.headers()["retry-after"]);
    if (!/^Rate limit exceeded, retry in /i.test(data.error?.message ?? "") || !(retry > 0 && retry <= 60)) {
      throw new Error("Unexpected sign-in throttle");
    }
    await expect(submit).toBeEnabled();
    await new Promise((resolve) => setTimeout(resolve, (retry + 0.1) * 1000));
  }
  await expect(page).toHaveURL(/\/console\/playground/);
}

test("instructor publishes and grades one learner execution after its admission response is lost", async ({
  page: instructorPage, browser, baseURL,
}, testInfo) => {
  test.setTimeout(300000);
  const owner = await account("instructor");
  const learner = await account("learner");
  const project = (await call("/v1/projects", 200, owner.accessToken)).items[0];
  const member = await call(`/v1/organizations/${project.organization_id}/members`, 201, owner.accessToken,
    { email: learner.email, role: "viewer" });
  const hiddenInput = "synthetic-browser-hidden-input";
  const hiddenExpected = hiddenInput.toUpperCase();
  const challenge = await call("/v1/challenges", 201, owner.accessToken, {
    projectId: project.id, slug: `education-browser-${crypto.randomUUID()}`,
    title: "Synthetic uppercase exercise", description: "Uppercase the given line",
    difficulty: "easy", visibility: "private", judge: "exact", languages: ["python"],
    tests: [
      { stdin: "sample\n", expected: "SAMPLE\n", hidden: false, weight: 1 },
      { stdin: hiddenInput + "\n", expected: hiddenExpected + "\n", hidden: true, weight: 1 },
    ],
  });

  await signIn(instructorPage, owner);
  await instructorPage.goto("/console/education");
  await instructorPage.getByLabel("New course title").fill("Synthetic browser education course");
  await instructorPage.getByRole("button", { name: "Create course", exact: true }).click();
  await instructorPage.getByRole("button", { name: "Publish course", exact: true }).click();
  await expect(instructorPage.getByLabel("Choose course").locator("option:checked"))
    .toContainText("(published)");
  await instructorPage.getByLabel("New assignment title").fill("Uppercase assignment");
  await instructorPage.getByLabel("Published challenge UUID").fill(challenge.id);
  await instructorPage.getByRole("button", { name: "Create draft", exact: true }).click();
  const assignmentRow = instructorPage.getByRole("row").filter({ hasText: "Uppercase assignment" });
  await assignmentRow.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(assignmentRow.getByRole("cell", { name: "published", exact: true })).toBeVisible();
  await instructorPage.getByLabel("Learner user UUID").fill(member.user_id);
  await instructorPage.getByRole("button", { name: "Enroll learner", exact: true }).click();
  await expect(instructorPage.getByText("Learner enrolled successfully.")).toBeVisible();
  await assignmentRow.getByRole("button", { name: "View grades" }).click();
  const gradeRow = instructorPage.getByRole("row").filter({
    has: instructorPage.getByRole("cell", { name: member.user_id, exact: true }),
  }).filter({ hasNotText: learner.email });
  await expect(gradeRow.getByRole("cell").nth(1)).toHaveText("0");
  await expect(gradeRow.getByRole("cell").nth(3)).toHaveText("—");

  const learnerContext = await browser.newContext({ baseURL });
  try {
    const learnerPage = await learnerContext.newPage();
    await signIn(learnerPage, learner);
    await learnerPage.goto("/console/education/learn");
    await learnerPage.getByLabel("Learning project").selectOption(project.id);
    await learnerPage.getByLabel("Enrolled course").selectOption({ label: "Synthetic browser education course" });
    await expect(learnerPage.getByRole("heading", { name: "Uppercase assignment" })).toBeVisible();
    await learnerPage.getByRole("button", { name: "Reserve attempt" }).click();
    await expect(learnerPage.getByText("Used 1 of 1 attempts.")).toBeVisible();
    await learnerPage.getByLabel("Reserved attempt").selectOption({ label: "Attempt 1" });
    const attemptId = await learnerPage.getByLabel("Reserved attempt").inputValue();
    await learnerPage.getByLabel("Execution runtime").selectOption("python:3.13");
    await learnerPage.getByLabel("Solution source code").fill("print(input().upper())");

    let forwardedPosts = 0;
    let upstreamStatus = 0;
    let admittedId = "";
    await learnerPage.route(`${api}/v1/submissions`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      forwardedPosts++;
      try {
        expect(route.request().postDataJSON().educationAttemptId).toBe(attemptId);
        const admitted = await route.fetch({ maxRetries: 0, timeout: 20000 });
        upstreamStatus = admitted.status();
        if (admitted.ok()) admittedId = (await admitted.json()).id;
      } finally {
        // The real API has answered; only the browser-facing response is lost.
        await route.abort("failed");
      }
    });
    learnerPage.once("dialog", (dialog) => dialog.accept());
    await learnerPage.getByRole("button", { name: "Submit for grading", exact: true }).click();
    const recovery = learnerPage.getByRole("status").filter({ hasText: "Execution recovered from attempt history" });
    await expect(recovery).toBeVisible({ timeout: 30000 });
    expect(upstreamStatus).toBe(202);
    expect(forwardedPosts).toBe(1);
    expect(admittedId).toMatch(/^[0-9a-f-]{36}$/);
    await expect(recovery.getByRole("link")).toHaveAttribute("href", `/console/submissions/${admittedId}`);
    await expect(learnerPage.getByRole("button", { name: "Submit for grading" })).toHaveCount(0);
    await expect(learnerPage.locator('.error[role="alert"]')).toHaveCount(0);
    await expect.poll(async () => {
      const refresh = learnerPage.waitForResponse(
        response => response.request().method() === "GET" && /\/assignments\/[^/]+\/attempts$/.test(response.url()),
      );
      await learnerPage.getByRole("button", { name: "View my attempts" }).click();
      return (await (await refresh).json()).items?.[0]?.verdict;
    }, { timeout: 90000, intervals: [1000, 1500, 2000] }).toBe("accepted");
    const attemptRow = learnerPage.getByRole("row").filter({ hasText: "accepted" });
    await expect(attemptRow.getByRole("cell").nth(4)).toHaveText("100");
    const learnerImage = testInfo.outputPath("education-learner-recovered.png");
    await learnerPage.screenshot({ path: learnerImage, fullPage: true });
    await testInfo.attach("Learner recovered execution", { path: learnerImage, contentType: "image/png" });

    await recovery.getByRole("link").click();
    await expect(learnerPage.getByRole("heading", { name: "Submission details" })).toBeVisible();
    await expect(learnerPage.getByText("Hidden inputs and outputs remain private")).toBeVisible();
    await expect(learnerPage.locator("body")).not.toContainText(hiddenInput);
    await expect(learnerPage.locator("body")).not.toContainText(hiddenExpected);
    expect(forwardedPosts).toBe(1);

    await assignmentRow.getByRole("button", { name: "View grades" }).click();
    await expect(gradeRow.getByRole("cell").nth(1)).toHaveText("1");
    await expect(gradeRow.getByRole("cell").nth(2)).toHaveText("1");
    await expect(gradeRow.getByRole("cell").nth(3)).toHaveText(/^100(?:\.0+)?$/);
    const all = await call(`/v1/submissions?projectId=${project.id}`, 200, owner.accessToken);
    expect(all.items.map((item: { id: string }) => item.id)).toEqual([admittedId]);
    const gradeImage = testInfo.outputPath("education-instructor-gradebook.png");
    await instructorPage.screenshot({ path: gradeImage, fullPage: true });
    await testInfo.attach("Instructor gradebook", { path: gradeImage, contentType: "image/png" });
  } finally {
    await learnerContext.close();
  }
});
