// sendgrid/send-email@1: sends one e-mail through SendGrid v3 (POST /v3/mail/send); 202 and the id in X-Message-Id.
// The API key comes only from the step's `sendgrid` connection. SendGrid takes no idempotency key, so the e-mail goes
// out only on the step's first start (ctx.stepStarts 1, or null outside a run); a later start answers maybe_sent.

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
  ipPoolName?: string;
  tags?: Record<string, string>;
};
type Ctx = { stepStarts?: number | null; connections?: { sendgrid?: { apiKey?: string; apiBase?: string } } };
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "sendgrid" };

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

// "Name <a@example.com>" -> {email, name}; a bare address -> {email}.
function address(s: string): { email: string; name?: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(s);
  return m ? (m[1] ? { email: m[2]!.trim(), name: m[1] } : { email: m[2]!.trim() }) : { email: s.trim() };
}
const addresses = (xs?: string[]) => (xs?.length ? xs.map(address) : undefined);

function body(input: Input) {
  const content = [];
  // SendGrid wants text/plain first, then text/html.
  if (input.text !== undefined) content.push({ type: "text/plain", value: input.text });
  if (input.html !== undefined) content.push({ type: "text/html", value: input.html });
  return {
    personalizations: [{ to: addresses(input.to), cc: addresses(input.cc), bcc: addresses(input.bcc) }],
    from: address(input.from),
    reply_to: input.replyTo ? address(input.replyTo) : undefined,
    subject: input.subject,
    content,
    attachments: input.attachments?.map((a) => ({
      content: a.contentBase64!.replace(/\s+/g, ""),
      filename: a.filename,
      type: a.contentType ?? "application/octet-stream",
      disposition: a.contentId ? "inline" : "attachment",
      content_id: a.contentId,
    })),
    custom_args: input.tags,
    headers: input.headers,
    ip_pool_name: input.ipPoolName,
  };
}

// SendGrid's errors: {errors: [{message, field, help}]}.
function failure(status: number, text: string) {
  let b: any = null;
  try {
    b = JSON.parse(text);
  } catch {}
  const msgs = Array.isArray(b?.errors) ? b.errors.map((e: any) => (e?.field ? `${e.field}: ${e.message}` : e?.message)).filter(Boolean) : [];
  const said = msgs.length ? msgs.join("; ") : `HTTP ${status}: ${text.slice(0, 200)}`;
  if (status === 429) return fail("rate_limited", said);
  if (status >= 500 || status < 300) return fail("upstream_unavailable", said);
  if (/credits exceeded/i.test(said)) return fail("quota_exceeded", said); // SendGrid answers 401 "Maximum credits exceeded"
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  return fail("invalid_input", said);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.sendgrid;
  if (!conn?.apiKey) throw fail("unauthorized", "the sendgrid connection has no apiKey field");
  check(input);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "sendgrid" };

  const base = (conn.apiBase ?? "https://api.sendgrid.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v3/mail/send`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body(input)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError")
      throw fail("timeout", "SendGrid did not answer in time: the e-mail may have been sent, and a retry of this step will not send it again");
    throw fail("upstream_unavailable", `SendGrid did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  // 202: accepted for delivery. The id may be absent; the e-mail is still on its way.
  if (res.status === 202 || res.status === 200) return { status: "sent", id: res.headers.get("x-message-id") ?? "", provider: "sendgrid" };
  throw failure(res.status, text);
}
