// zendesk/create-ticket@1: opens a support ticket (POST /api/v2/tickets.json).
// Credentials come only from the step's `zendesk` connection: an agent email with an API token (Basic
// "{email}/token:{apiToken}") or an OAuth access token (Bearer). Zendesk takes an Idempotency-Key on ticket creation,
// so the node sends ctx.stepKey: a retried or replayed step gets the same ticket back, never a second one.

type Input = {
  subject: string;
  body?: string;
  htmlBody?: string;
  requester?: { email: string; name?: string };
  priority?: "urgent" | "high" | "normal" | "low";
  type?: "problem" | "incident" | "question" | "task";
  tags?: string[];
  externalId?: string;
};
type Conn = { subdomain?: string; email?: string; apiToken?: string; oauthToken?: string; apiBase?: string };
type Ctx = { stepKey?: string | null; attempt?: number; stepStarts?: number | null; connections?: { zendesk?: Conn } };
type Output = { status: "created"; ticketId: number; ticketStatus: string; url: string; replayed: boolean };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

function authorization(conn: Conn): string {
  if (conn.oauthToken) return `Bearer ${conn.oauthToken}`;
  if (conn.email && conn.apiToken) return `Basic ${btoa(`${conn.email}/token:${conn.apiToken}`)}`;
  throw new Error("the zendesk connection needs email and apiToken, or oauthToken");
}

function baseUrl(conn: Conn): string {
  if (conn.apiBase) return conn.apiBase.replace(/\/+$/, "");
  if (!conn.subdomain || !/^[a-z0-9][a-z0-9-]*$/i.test(conn.subdomain)) throw new Error("the zendesk connection has no valid subdomain field");
  return `https://${conn.subdomain}.zendesk.com`;
}

function validate(input: Input) {
  if (!input.subject?.trim()) throw fail("invalid_input", "subject is empty");
  if (!input.body?.trim() && !input.htmlBody?.trim()) throw fail("invalid_input", "give body or htmlBody: the ticket's first comment");
  if (input.requester && !/^[^@\s]+@[^@\s]+$/.test(input.requester.email ?? "")) throw fail("invalid_input", "requester.email is not an email address");
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.zendesk;
  if (!conn) throw new Error("the step has no zendesk connection");
  const auth = authorization(conn);
  const base = baseUrl(conn);
  validate(input);

  const ticket = {
    subject: input.subject,
    comment: input.htmlBody ? { html_body: input.htmlBody } : { body: input.body },
    requester: input.requester ? { email: input.requester.email, name: input.requester.name } : undefined,
    priority: input.priority,
    type: input.type,
    tags: input.tags,
    external_id: input.externalId,
  };
  const headers: Record<string, string> = { authorization: auth, "content-type": "application/json", accept: "application/json" };
  if (ctx.stepKey) headers["idempotency-key"] = ctx.stepKey;

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/api/v2/tickets.json`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ticket }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Zendesk did not answer in ${TIMEOUT_MS / 1000} s`);
    const why = NEVER_LEFT.has(e?.code) ? "nothing was sent" : "the ticket may have been created; a retry with the same step key returns it";
    throw fail("upstream_unavailable", `Zendesk could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); ${why}`);
  }
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}

  if (res.ok && data?.ticket?.id) {
    const t = data.ticket;
    return {
      status: "created",
      ticketId: Number(t.id),
      ticketStatus: String(t.status ?? "new"),
      url: `${base}/agent/tickets/${t.id}`,
      replayed: res.headers.get("x-idempotency-lookup") === "hit",
    };
  }
  throw zendeskError(res, data);
}

// A Zendesk error answer as one of the contract's codes. Zendesk says {error, description, details?}.
function zendeskError(res: Response, data: any): Error {
  const details = data?.details
    ? Object.entries(data.details)
        .flatMap(([field, list]) => (Array.isArray(list) ? list : []).map((d: any) => `${field}: ${d?.description ?? d?.error ?? "invalid"}`))
        .join("; ")
    : "";
  const err = typeof data?.error === "string" ? data.error : data?.error?.title;
  const said = [data?.description ?? err ?? `HTTP ${res.status}`, details].filter(Boolean).join(": ");
  const s = res.status;
  if (res.ok) return fail("upstream_unavailable", "Zendesk answered without a ticket");
  if (s === 429) return fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s === 401) return fail("unauthorized", said);
  if (s === 403) return fail("forbidden", said);
  if (s === 404) return fail("not_found", said);
  if (s === 409 || err === "IdempotentRequestError") return fail("conflict", `${said} (this step key was used with another ticket)`);
  if (s < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}; a retry with the same step key returns the ticket if it was created`);
}
