// intercom/create-conversation@1: starts a conversation on behalf of a user or lead (POST /conversations).
// The access token comes only from the step's `intercom` connection. Intercom takes no idempotency key on this call,
// so a step that has started before (ctx.stepStarts > 1: a crash or a timeout after it began) sends nothing and
// answers maybe_created.

type Input = { from: { type: "user" | "contact" | "lead"; id: string }; body: string; createdAt?: number };
type Conn = { accessToken?: string; apiVersion?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { intercom?: Conn } };
type Output = { status: "created" | "maybe_created"; messageId?: string; conversationId?: string; createdAt?: number };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.intercom;
  if (!conn?.accessToken) throw new Error("the intercom connection has no accessToken field");
  if (!input.from?.id?.trim()) throw fail("invalid_input", "from.id is empty");
  if (!["user", "contact", "lead"].includes(input.from.type)) throw fail("invalid_input", "from.type must be user, contact or lead");
  if (!input.body?.trim()) throw fail("invalid_input", "body is empty");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };

  const base = (conn.apiBase ?? "https://api.intercom.io").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/conversations`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${conn.accessToken}`,
        accept: "application/json",
        "content-type": "application/json",
        "intercom-version": conn.apiVersion ?? "2.11",
      },
      body: JSON.stringify({ from: { type: input.from.type, id: input.from.id }, body: input.body, created_at: input.createdAt }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Intercom did not answer in ${TIMEOUT_MS / 1000} s; the conversation may have been created`);
    const why = NEVER_LEFT.has(e?.code) ? "nothing was sent" : "the conversation may have been created";
    throw fail("upstream_unavailable", `Intercom could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); ${why}`);
  }
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}

  if (res.ok && data?.id) {
    return {
      status: "created",
      messageId: String(data.id),
      conversationId: data.conversation_id == null ? undefined : String(data.conversation_id),
      createdAt: typeof data.created_at === "number" ? data.created_at : undefined,
    };
  }
  throw intercomError(res, data);
}

// Intercom's error answer is {type: "error.list", request_id, errors: [{code, message}]}.
function intercomError(res: Response, data: any): Error {
  const first = Array.isArray(data?.errors) ? data.errors[0] : null;
  const said = first ? [first.code, first.message].filter(Boolean).join(": ") : `HTTP ${res.status}`;
  const s = res.status;
  if (res.ok) return fail("upstream_unavailable", "Intercom answered without a message id; the conversation may have been created");
  if (s === 429) return fail("rate_limited", `${said} (retry after ${retryAfter(res)} s)`);
  if (s === 401) return fail("unauthorized", said);
  if (s === 403) return fail("forbidden", said);
  if (s === 404) return fail("not_found", said);
  if (s === 409) return fail("conflict", said);
  if (s < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}; the conversation may have been created`);
}

// Intercom says when its window resets (X-RateLimit-Reset, epoch seconds); Retry-After when a proxy sets it.
function retryAfter(res: Response): string {
  const after = res.headers.get("retry-after");
  if (after) return after;
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  return reset ? String(Math.max(0, reset - Math.floor(Date.now() / 1000))) : "?";
}
