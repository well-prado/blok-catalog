// crisp/send-message@1: sends a message into a Crisp conversation
// (POST /v1/website/{website_id}/conversation/{session_id}/message).
// The plugin token comes only from the step's `crisp` connection (identifier and key, Basic auth, with the
// X-Crisp-Tier header). Crisp takes no idempotency key, so a step that has started before (ctx.stepStarts > 1) sends
// nothing and answers maybe_sent.

type Input = {
  websiteId: string;
  sessionId: string;
  text: string;
  type?: "text" | "note";
  from?: "operator" | "user";
  origin?: string;
  nickname?: string;
  avatar?: string;
};
type Conn = { identifier?: string; key?: string; tier?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { crisp?: Conn } };
type Output = { status: "sent" | "maybe_sent"; sessionId: string; fingerprint?: number };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.crisp;
  if (!conn?.identifier || !conn?.key) throw new Error("the crisp connection needs identifier and key fields");
  if (!UUID.test(input.websiteId ?? "")) throw fail("invalid_input", "websiteId must be the website's UUID");
  if (!/^session_[0-9a-f-]{36}$/i.test(input.sessionId ?? "")) throw fail("invalid_input", "sessionId must look like session_<uuid>");
  if (!input.text?.trim()) throw fail("invalid_input", "text is empty");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", sessionId: input.sessionId };

  const base = (conn.apiBase ?? "https://api.crisp.chat").replace(/\/+$/, "");
  const path = `/v1/website/${encodeURIComponent(input.websiteId)}/conversation/${encodeURIComponent(input.sessionId)}/message`;
  const user = input.nickname || input.avatar ? { nickname: input.nickname, avatar: input.avatar } : undefined;
  let res: Response;
  let text: string;
  try {
    res = await fetch(base + path, {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${conn.identifier}:${conn.key}`)}`,
        "x-crisp-tier": conn.tier ?? "plugin",
        "content-type": "application/json",
      },
      body: JSON.stringify({ type: input.type ?? "text", from: input.from ?? "operator", origin: input.origin ?? "chat", content: input.text, user }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Crisp did not answer in ${TIMEOUT_MS / 1000} s; the message may have been sent`);
    const why = NEVER_LEFT.has(e?.code) ? "nothing was sent" : "the message may have been sent";
    throw fail("upstream_unavailable", `Crisp could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); ${why}`);
  }
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}

  if (res.ok && data?.error === false) {
    const fingerprint = data?.data?.fingerprint;
    return { status: "sent", sessionId: input.sessionId, fingerprint: typeof fingerprint === "number" ? fingerprint : undefined };
  }
  // Crisp's error answer is {error: true, reason, data}.
  const said = typeof data?.reason === "string" ? data.reason : `HTTP ${res.status}`;
  const s = res.status;
  if (res.ok) throw fail("upstream_unavailable", "Crisp answered without dispatching; the message may have been sent");
  if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s === 401) throw fail("unauthorized", said);
  if (s === 402) throw fail("quota_exceeded", `${said} (the website's Crisp plan does not allow this)`);
  if (s === 403) throw fail("forbidden", said);
  if (s === 404) throw fail("not_found", said);
  if (s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said}; the message may have been sent`);
}
