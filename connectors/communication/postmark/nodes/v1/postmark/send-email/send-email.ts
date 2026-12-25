// postmark/send-email@1: sends one e-mail through Postmark (POST /email), the server token in X-Postmark-Server-Token.
// The token comes only from the step's `postmark` connection. Postmark takes no idempotency key, so the e-mail goes out
// only on the step's first start (ctx.stepStarts 1, or null outside a run); a later start answers maybe_sent.

type Attachment = { filename: string; contentBase64?: string; storageKey?: string; contentType?: string; contentId?: string };
type Input = {
  to: string[];
  from: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  cc?: string[];
  bcc?: string[];
  attachments?: Attachment[];
  headers?: Record<string, string>;
  tags?: Record<string, string>;
  messageStream?: string;
};
type Ctx = { stepStarts?: number | null; connections?: { postmark?: { serverToken?: string; apiBase?: string } } };
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "postmark" };

const TIMEOUT_MS = 15_000;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function check(input: Input) {
  if (!Array.isArray(input.to) || !input.to.length) throw fail("invalid_input", "to needs at least one address");
  if (input.html === undefined && input.text === undefined) throw fail("invalid_input", "give html, text or both");
  for (const a of input.attachments ?? []) {
    if (a.storageKey !== undefined)
      throw fail("invalid_input", `attachment ${a.filename}: storageKey is not supported here; read the file with a storage/* node and pass contentBase64`);
    if (typeof a.contentBase64 !== "string" || !BASE64.test(a.contentBase64.replace(/\s+/g, "")))
      throw fail("invalid_input", `attachment ${a.filename}: contentBase64 must be base64`);
  }
}

const list = (xs?: string[]) => (xs?.length ? xs.join(", ") : undefined);

function body(input: Input) {
  return {
    From: input.from,
    To: list(input.to),
    Cc: list(input.cc),
    Bcc: list(input.bcc),
    Subject: input.subject,
    HtmlBody: input.html,
    TextBody: input.text,
    ReplyTo: input.replyTo,
    Headers: input.headers && Object.entries(input.headers).map(([Name, Value]) => ({ Name, Value })),
    Metadata: input.tags,
    MessageStream: input.messageStream,
    Attachments: input.attachments?.map((a) => ({
      Name: a.filename,
      Content: a.contentBase64!.replace(/\s+/g, ""),
      ContentType: a.contentType ?? "application/octet-stream",
      ContentID: a.contentId && `cid:${a.contentId}`,
    })),
  };
}

// Postmark's API error codes (https://postmarkapp.com/developer/api/overview#error-codes) decide, the HTTP status
// only when there is none.
const REJECTED = new Set([400, 401, 406, 412]); // sender signature missing/unconfirmed, inactive recipient, pending account
const QUOTA = new Set([405]); // the account ran out of credits

function failure(status: number, text: string) {
  let b: any = null;
  try {
    b = JSON.parse(text);
  } catch {}
  const code = typeof b?.ErrorCode === "number" ? b.ErrorCode : null;
  const said = code !== null ? `${code}: ${b.Message}` : `HTTP ${status}: ${text.slice(0, 200)}`;
  if (status === 429) return fail("rate_limited", said);
  if (status >= 500 || status < 300) return fail("upstream_unavailable", said);
  if (code === 10 || status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (code !== null && QUOTA.has(code)) return fail("quota_exceeded", said);
  if (code !== null && REJECTED.has(code)) return fail("provider_rejected", said);
  return fail("invalid_input", said);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.postmark;
  if (!conn?.serverToken) throw fail("unauthorized", "the postmark connection has no serverToken field");
  check(input);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "postmark" };

  const base = (conn.apiBase ?? "https://api.postmarkapp.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/email`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "x-postmark-server-token": conn.serverToken },
      body: JSON.stringify(body(input)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError")
      throw fail("timeout", "Postmark did not answer in time: the e-mail may have been sent, and a retry of this step will not send it again");
    throw fail("upstream_unavailable", `Postmark did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (res.status === 200) {
    let b: any = null;
    try {
      b = JSON.parse(text);
    } catch {}
    if (b?.ErrorCode === 0 && typeof b?.MessageID === "string") return { status: "sent", id: b.MessageID, provider: "postmark" };
    if (typeof b?.ErrorCode === "number" && b.ErrorCode !== 0) throw failure(422, text);
  }
  throw failure(res.status, text);
}
