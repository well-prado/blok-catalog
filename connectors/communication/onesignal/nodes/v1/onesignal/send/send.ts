// onesignal/send@1 (implements push/send@1): sends a push notification through OneSignal's REST API to subscription
// ids, or to segments. The app id and API key come only from the step's `onesignal` connection. OneSignal takes an
// idempotency_key (a UUID, kept 30 days): the node sends one derived from ctx.stepKey, so a retried or replayed step
// gets the first notification back instead of a second one.
import { createHash, randomUUID } from "node:crypto";

type Input = { tokens: string[]; segments?: string[]; title: string; body: string; data?: Record<string, string>; badge?: number };
type Ctx = { stepKey?: string | null; connections?: { onesignal?: { appId?: string; apiKey?: string; apiBase?: string } } };
type Failure = { token: string; reason: string };
type Output = { status: "sent"; sent: number; failed: Failure[]; id?: string };
type Code = "invalid_input" | "unauthorized" | "forbidden" | "not_found" | "rate_limited" | "upstream_unavailable" | "timeout";

const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: Code, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// A UUID (version 8: custom) that is the same for the same step: the step's idempotency key.
function uuidFrom(seed: string): string {
  const b = createHash("sha256").update(seed).digest().subarray(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x80;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function codeFor(status: number): Code {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.onesignal;
  if (!conn?.appId || !conn.apiKey) throw fail("unauthorized", "the onesignal connection needs its appId and apiKey fields");
  const tokens = input.tokens ?? [];
  const segments = input.segments ?? [];
  if (!tokens.length === !segments.length) throw fail("invalid_input", "give subscription ids in tokens or segment names in segments, not both; nothing was sent");

  const request = {
    app_id: conn.appId,
    target_channel: "push",
    ...(tokens.length ? { include_subscription_ids: tokens } : { included_segments: segments }),
    headings: { en: input.title },
    contents: { en: input.body },
    data: input.data,
    ...(input.badge === undefined ? {} : { ios_badgeType: "SetTo", ios_badgeCount: input.badge }),
    idempotency_key: ctx.stepKey ? uuidFrom(ctx.stepKey) : randomUUID(),
  };
  const base = (conn.apiBase ?? "https://api.onesignal.com").replace(/\/+$/, "");
  let res: Response;
  let body: any = null;
  try {
    res = await fetch(`${base}/notifications?c=push`, {
      method: "POST",
      headers: { authorization: `Key ${conn.apiKey}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {}
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `OneSignal did not answer in ${TIMEOUT_MS / 1000} s; retrying is safe (idempotency key)`);
    throw fail("upstream_unavailable", `OneSignal did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); retrying is safe (idempotency key)`);
  }
  const list = Array.isArray(body?.errors) ? body.errors.map(String) : [];
  const said = list.length ? list.join("; ") : `HTTP ${res.status}`;
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status !== 200) throw fail(codeFor(res.status), said);
  if (typeof body?.id !== "string") throw fail("upstream_unavailable", "OneSignal answered without a notification id");

  if (!body.id) {
    // Message Not Sent: nobody it could reach.
    if (!list.some((m: string) => /not subscribed/i.test(m))) throw fail("invalid_input", said);
    return { status: "sent", sent: 0, failed: tokens.map((token) => ({ token, reason: "expired" })) };
  }
  const invalid = new Set<string>(Array.isArray(body.errors?.invalid_player_ids) ? body.errors.invalid_player_ids : []);
  const failed = tokens.filter((t) => invalid.has(t)).map((token) => ({ token, reason: "expired" }));
  return { status: "sent", sent: tokens.length - failed.length, failed, id: body.id };
}
