/** Respect the real API's shared IP budget; never disable its rate limiter for CI.
 * Budget probes may retry only Fastify IP throttles so application budget errors remain visible.
 */
export async function limitedFetch(
  url: string,
  options: RequestInit,
  scope: "retry-after" | "ip-rate-limit" = "retry-after",
) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, options);
    const retryAfter = response.headers.get("retry-after");
    if (response.status !== 429 || retryAfter === null || attempt >= 2)
      return response;
    if (scope === "ip-rate-limit") {
      const data = await response.clone().json().catch(() => null);
      const message = data?.error?.message;
      if (typeof message !== "string" || !/^Rate limit exceeded, retry in /i.test(message))
        return response;
    }
    const seconds = Number(retryAfter);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
      return response;
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, (seconds + 0.1) * 1000));
  }
}
