// The one place the posthog nodes talk HTTP to PostHog. An event carries ctx.stepKey turned into a UUID as its uuid,
// which PostHog deduplicates on, so a retried step records one event. Never put the project key or the request in an
// error message.

export type Ctx = {
  stepKey?: string | null;
  connections?: { posthog?: { apiKey?: string; host?: string; apiBase?: string } };
};

const TIMEOUT_MS = 10_000;
const HOST = "https://us.i.posthog.com";

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connectionOf(ctx: Ctx) {
  const conn = ctx.connections?.posthog;
  if (!conn?.apiKey) throw fail("unauthorized", "the posthog connection has no apiKey");
  return { apiKey: conn.apiKey, base: (conn.apiBase ?? conn.host ?? HOST).replace(/\/+$/, "") };
}

// A name-based UUID (version 5 layout over SHA-1): the same stepKey always gives the same event uuid. Outside a run,
// a random one.
export async function eventUuid(stepKey?: string | null) {
  if (!stepKey) return crypto.randomUUID();
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`blok-step:${stepKey}`)));
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = [...h.subarray(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// POSTs JSON and answers the parsed body of a 2xx. `onTimeout` is the code a lost answer gets: "timeout" for an event
// (it may be recorded; the uuid makes a resend one event), "upstream_unavailable" for a read.
export async function post(url: string, body: unknown, onTimeout: "timeout" | "upstream_unavailable"): Promise<any> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail(onTimeout, "PostHog did not answer in time");
    throw fail("upstream_unavailable", `PostHog could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  if (res.ok) return parsed;
  const said = typeof parsed?.detail === "string" ? `PostHog: ${parsed.detail}` : `PostHog answered HTTP ${res.status}`;
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status === 401) throw fail("unauthorized", said);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 400 || res.status === 413 || res.status === 422) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", said);
}

// One event to the capture endpoint (POST /i/v0/e/). Answers the uuid it was sent with.
export async function capture(ctx: Ctx, event: string, distinctId: string, properties: Record<string, unknown>, timestamp?: string) {
  const { apiKey, base } = connectionOf(ctx);
  if (!event) throw fail("invalid_input", "event is empty");
  if (!distinctId) throw fail("invalid_input", "distinctId is empty");
  if (timestamp !== undefined && Number.isNaN(Date.parse(timestamp))) throw fail("invalid_input", "timestamp is not an ISO 8601 time");
  const uuid = await eventUuid(ctx.stepKey);
  await post(
    `${base}/i/v0/e/`,
    { api_key: apiKey, event, distinct_id: distinctId, properties: { $lib: "blok-catalog", ...properties }, uuid, ...(timestamp ? { timestamp } : {}) },
    "timeout",
  );
  return uuid;
}
