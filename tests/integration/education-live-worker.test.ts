import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, createHash } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import { limitedFetch } from "./http.js";

// All accounts, challenges and source code in this suite are synthetic.
// This test requires the CI Compose API, scheduler and a real Python worker.
const base = process.env.API_URL || "http://localhost:4000";
const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL ||
    "postgresql://codearena:development-db-password@localhost:5432/codearena",
});
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
let orgId = "";
let projectId = "";


async function issueToken(userId: string) {
  const refreshToken = randomBytes(32).toString("base64url");
  await db.query(
    "INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')",
    [userId, createHash("sha256").update(refreshToken).digest("hex")],
  );
  const res = await limitedFetch(base + "/v1/auth/refresh", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  expect(res.status).toBe(200);
  return (await res.json()).accessToken as string;
}

async function request(path: string, role: string, method = "GET", body?: unknown) {
  const res = await limitedFetch(base + path, {
    method,
    headers: {
      Authorization: `Bearer ${tokens[role]}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
}

async function awaitCompletion(id: string) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const result = await request(`/v1/submissions/${id}`, "learner");
    expect(result.status).toBe(200);
    if (["completed", "failed", "cancelled", "timed_out"].includes(result.body.submission.state))
      return result.body;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Real worker did not reach a terminal state within 120 seconds");
}

beforeAll(async () => {
  for (const role of ["owner", "learner", "outsider"]) {
    ids[role] = (await db.query(
      "INSERT INTO users(email,password_hash) VALUES($1,'unused') RETURNING id",
      [`education-live-${role}-${crypto.randomUUID()}@example.com`],
    )).rows[0].id;
  }
  orgId = (await db.query(
    "INSERT INTO organizations(name) VALUES($1) RETURNING id",
    [`Education live worker ${crypto.randomUUID()}`],
  )).rows[0].id;
  for (const role of ["owner", "learner"]) {
    await db.query(
      "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)",
      [orgId, ids[role], role === "owner" ? "owner" : "viewer"],
    );
  }
  projectId = (await db.query(
    "INSERT INTO projects(organization_id,name) VALUES($1,'Education live worker') RETURNING id",
    [orgId],
  )).rows[0].id;
  for (const role of ["owner", "learner", "outsider"])
    tokens[role] = await issueToken(ids[role]);
});

// CI destroys the disposable Compose database after the suite. Do not manually
// delete worker-owned submissions while asynchronous audit/outbox references exist.
afterAll(async () => {
  await db.end();
});

type Fixture = { stdin: string; expected: string; hidden: boolean; weight: number; wallTimeMs?: number };

async function reserveFor(tests: Fixture[]) {
  const challenge = await request("/v1/challenges", "owner", "POST", {
    projectId, slug: `education-live-${crypto.randomUUID()}`,
    title: "Synthetic echo exercise", description: "Echo one line.",
    difficulty: "easy", visibility: "private", judge: "exact",
    languages: ["python"], tests,
  });
  expect(challenge.status).toBe(201);
  const challengeId: string = challenge.body.id;
  const course = await request("/v1/education/courses", "owner", "POST", {
    projectId, title: "Synthetic real-worker course",
  });
  expect(course.status).toBe(201);
  const coursePath = `/v1/education/courses/${course.body.id}`;
  const assignment = await request(`${coursePath}/assignments`, "owner", "POST", {
    title: "Echo challenge", challengeId, maxAttempts: 1,
  });
  expect(assignment.status).toBe(201);
  expect((await request(`${coursePath}/status`, "owner", "PATCH", { status: "published" })).status).toBe(200);
  expect((await request(`${coursePath}/assignments/${assignment.body.id}/status`,
    "owner", "PATCH", { status: "published" })).status).toBe(200);
  expect((await request(`${coursePath}/enrollments`, "owner", "POST", { userId: ids.learner })).status).toBe(201);

  const assignmentPath = `/v1/education/assignments/${assignment.body.id}`;
  const attemptsPath = `${assignmentPath}/attempts`;
  const reserved = await request(attemptsPath, "learner", "POST", {});
  expect(reserved.status).toBe(201);
  const attemptId: string = reserved.body.id;
  return { assignmentPath, attemptsPath, challengeId, attemptId };
}

function solution(challengeId: string, attemptId: string, source: string) {
  return {
    projectId, language: "python", version: "3.13", source, stdin: "",
    mode: "challenge", challengeId, educationAttemptId: attemptId,
  };
}

async function dropAdmissionResponse(payload: ReturnType<typeof solution>) {
  let upstreamStatus: number | undefined;
  let upstreamRequests = 0;
  let upstreamError: unknown;
  // The client sees a broken connection. The proxy waits for the real API's
  // response, which can only be written after the admission transaction commits.
  const proxy = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/submissions") {
      res.writeHead(404).end();
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      upstreamRequests++;
      const upstream = await limitedFetch(base + "/v1/submissions", {
        method: "POST",
        headers: { Authorization: req.headers.authorization ?? "", "Content-Type": "application/json" },
        body: Buffer.concat(chunks),
        signal: AbortSignal.timeout(75000),
      }, "ip-rate-limit");
      await upstream.arrayBuffer();
      upstreamStatus = upstream.status;
    } catch (error) {
      upstreamError = error;
    } finally {
      res.destroy();
    }
  });
  await new Promise<void>((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = proxy.address();
    if (!address || typeof address === "string") throw new Error("Test proxy did not bind TCP");
    await expect(fetch(`http://127.0.0.1:${address.port}/v1/submissions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.learner}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(80000),
    })).rejects.toThrow();
    expect(upstreamError).toBeUndefined();
    expect(upstreamStatus).toBe(202);
    expect(upstreamRequests).toBe(1);
  } finally {
    await new Promise<void>((resolve, reject) => proxy.close(error => error ? reject(error) : resolve()));
  }
}

async function readUntilTimeLimit(id: string) {
  const response = await limitedFetch(base + `/v1/submissions/${id}/events`, {
    headers: { Authorization: `Bearer ${tokens.learner}` },
    signal: AbortSignal.timeout(120000),
  });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let stream = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error("Stream closed before the time-limit state");
      stream += decoder.decode(chunk.value, { stream: true });
      if (stream.includes('"state":"timed_out"')) return stream;
      if (stream.length > 65536) throw new Error("Unexpected output volume in a protected challenge");
    }
  } finally {
    await reader.cancel();
  }
}

async function verifyDurableGrade(
  fixture: Awaited<ReturnType<typeof reserveFor>>,
  submissionId: string,
  verdict: string,
  score: number,
  protectedValues: string[],
) {
  const { attemptsPath, assignmentPath, challengeId, attemptId } = fixture;
  const history = await request(attemptsPath, "learner");
  expect(history.status).toBe(200);
  expect(history.body.items).toHaveLength(1);
  expect(history.body.items[0]).toMatchObject({ id: attemptId, submission_id: submissionId, verdict });
  expect(history.body.items[0].score).not.toBeNull();
  expect(Number(history.body.items[0].score)).toBe(score);
  expect((await request(attemptsPath, "learner", "POST", {})).status).toBe(409);
  expect((await request(attemptsPath, "outsider")).status).toBe(403);
  expect((await request(`${attemptsPath}?userId=${ids.owner}`, "learner")).status).toBe(403);

  const grades = await request(`${assignmentPath}/grades`, "owner");
  expect(grades.status).toBe(200);
  expect(grades.body.items).toHaveLength(1);
  expect(grades.body.items[0]).toMatchObject({ user_id: ids.learner, attempt_count: 1, completed_count: 1 });
  expect(grades.body.items[0].best_score).not.toBeNull();
  expect(Number(grades.body.items[0].best_score)).toBe(score);
  const denied = await request(`${assignmentPath}/grades`, "learner");
  expect(denied.status).toBe(403);
  expect((await request(`/v1/education/attempts/${attemptId}/grade-override`, "learner", "PUT",
    { score: 100, reason: "Unauthorized" })).status).toBe(403);
  expect((await request(`/v1/education/attempts/${attemptId}/grade-override/history`, "learner")).status).toBe(403);
  const csvHeaders = { Authorization: `Bearer ${tokens.owner}` };
  const csv = await limitedFetch(base + assignmentPath + "/grades.csv", { headers: csvHeaders });
  expect(csv.status).toBe(200);
  const exported = await csv.text();
  expect(exported).toContain(submissionId);
  const gradeLine = exported.trim().split("\r\n")[1]?.split(",");
  expect(gradeLine?.[6]).toBe(JSON.stringify(verdict));
  expect(gradeLine?.[7]).toBe(JSON.stringify(String(score)));
  expect(Number(JSON.parse(gradeLine?.[9] ?? "null"))).toBe(score);
  const deniedCsv = await limitedFetch(base + assignmentPath + "/grades.csv", {
    headers: { Authorization: `Bearer ${tokens.learner}` },
  });
  expect(deniedCsv.status).toBe(403);
  const deniedCsvBody = await deniedCsv.text();

  const admitted = await db.query(
    "SELECT id FROM submissions WHERE project_id=$1 AND user_id=$2 AND challenge_id=$3",
    [projectId, ids.learner, challengeId],
  );
  expect(admitted.rows).toEqual([{ id: submissionId }]);
  const attempt = await db.query("SELECT submission_id FROM education_assignment_attempts WHERE id=$1", [attemptId]);
  expect(attempt.rows).toEqual([{ submission_id: submissionId }]);
  const audit = await db.query(
    "SELECT metadata FROM audit_logs WHERE user_id=$1 AND target=$2 AND action='education.attempt.submission.link'",
    [ids.learner, attemptId],
  );
  expect(audit.rows).toEqual([{ metadata: { submissionId, method: "atomic_admission" } }]);

  const response = await limitedFetch(base + `/v1/submissions/${submissionId}/events`, {
    headers: { Authorization: `Bearer ${tokens.learner}` },
    signal: AbortSignal.timeout(10000),
  });
  expect(response.status).toBe(200);
  const events = await response.text();
  expect(events).toContain("event: snapshot");
  expect(events).toContain(`"verdict":"${verdict}"`);
  for (const value of protectedValues) {
    for (const body of [history.body, grades.body, denied.body, exported, deniedCsvBody, events])
      expect(JSON.stringify(body)).not.toContain(value);
  }
  console.log("Education live-worker evidence", {
    revision: process.env.GITHUB_SHA || "local", attemptId, submissionId, verdict, score,
  });
}

describe("education attempt with a real judging worker", () => {
  it("recovers a lost post-commit response without duplicate execution and records Accepted/100", async () => {
    const hidden = "private-education-input";
    const fixture = await reserveFor([
      { stdin: "public-fixture\n", expected: "public-fixture\n", hidden: false, weight: 1 },
      { stdin: hidden + "\n", expected: hidden + "\n", hidden: true, weight: 1 },
    ]);
    const payload = solution(fixture.challengeId, fixture.attemptId, "print(input())");
    expect((await request("/v1/submissions", "outsider", "POST", payload)).status).toBe(403);
    // The owner has project access but cannot submit against the learner's reservation.
    expect((await request("/v1/submissions", "owner", "POST", payload)).status).toBe(404);
    await dropAdmissionResponse(payload);

    const recovered = await request(fixture.attemptsPath, "learner");
    expect(recovered.status).toBe(200);
    expect(recovered.body.items).toHaveLength(1);
    expect(recovered.body.items[0].id).toBe(fixture.attemptId);
    const submissionId: string = recovered.body.items[0].submission_id;
    expect(submissionId).toMatch(/^[0-9a-f-]{36}$/);
    const duplicate = await request("/v1/submissions", "learner", "POST", payload);
    expect(duplicate.status).toBe(409);
    expect(JSON.stringify(duplicate.body)).not.toContain(hidden);

    const finished = await awaitCompletion(submissionId);
    expect(finished.submission.state).toBe("completed");
    expect(finished.result.verdict).toBe("accepted");
    expect(Number(finished.result.score)).toBe(100);
    expect(finished.tests).toHaveLength(2);
    expect(finished.tests.some((t: { hidden: boolean }) => t.hidden)).toBe(true);
    expect(JSON.stringify(finished)).not.toContain(hidden);
    await verifyDurableGrade(fixture, submissionId, "accepted", 100, [hidden]);
  }, 180_000);

  it("uses a real Python wall deadline and grades the accepted portion without leaking hidden tests", async () => {
    const hiddenInput = "private-time-limit-input";
    const hiddenOutput = "private-time-limit-expected";
    const fixture = await reserveFor([
      { stdin: "quick\n", expected: "quick\n", hidden: false, weight: 1 },
      { stdin: hiddenInput + "\n", expected: hiddenOutput + "\n", hidden: true, weight: 3, wallTimeMs: 2000 },
    ]);
    const payload = solution(fixture.challengeId, fixture.attemptId,
      "import time\nvalue = input()\nprint(value, flush=True)\nif value != 'quick': time.sleep(8)");
    const admitted = await request("/v1/submissions", "learner", "POST", payload);
    expect(admitted.status).toBe(202);
    const submissionId: string = admitted.body.id;
    const [finished, liveEvents] = await Promise.all([
      awaitCompletion(submissionId),
      readUntilTimeLimit(submissionId),
    ]);
    expect(liveEvents).not.toContain("event: stdout");
    expect(liveEvents).not.toContain("event: stderr");
    expect(finished.submission.state).toBe("timed_out");
    expect(finished.submission.runtime_id).toBe("python:3.13");
    expect(finished.result.verdict).toBe("time_limit_exceeded");
    expect(Number(finished.result.score)).toBe(25);
    expect(finished.tests.map((test: { hidden: boolean; verdict: string }) => [test.hidden, test.verdict]))
      .toEqual([[false, "accepted"], [true, "time_limit_exceeded"]]);
    for (const value of [hiddenInput, hiddenOutput]) {
      expect(JSON.stringify(finished)).not.toContain(value);
      expect(liveEvents).not.toContain(value);
    }
    const ownerDetail = await request(`/v1/submissions/${submissionId}`, "owner");
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.body.result.verdict).toBe("time_limit_exceeded");
    await verifyDurableGrade(fixture, submissionId, "time_limit_exceeded", 25, [hiddenInput, hiddenOutput]);
  }, 180_000);
});
