// mailgun/send-email@1: sends one e-mail through Mailgun (POST /v3/<domain>/messages, multipart form, basic auth
// api:<key>) in the connection's region: us (api.mailgun.net, the default) or eu (api.eu.mailgun.net).
// The key comes only from the step's `mailgun` connection. Mailgun takes no idempotency key, so the e-mail goes out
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
};
type Conn = { apiKey?: string; domain?: string; region?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { mailgun?: Conn } };
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "mailgun" };

const TIMEOUT_MS = 15_000;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const REGIONS: Record<string, string> = { us: "https://api.mailgun.net", eu: "https://api.eu.mailgun.net" };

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

function form(input: Input) {
  const f = new FormData();
  f.append("from", input.from);
  for (const to of input.to) f.append("to", to);
  for (const cc of input.cc ?? []) f.append("cc", cc);
  for (const bcc of input.bcc ?? []) f.append("bcc", bcc);
  f.append("subject", input.subject);
  if (input.text !== undefined) f.append("text", input.text);
  if (input.html !== undefined) f.append("html", input.html);
  if (input.replyTo) f.append("h:Reply-To", input.replyTo);
  for (const [k, v] of Object.entries(input.headers ?? {})) f.append(`h:${k}`, v);
  for (const [k, v] of Object.entries(input.tags ?? {})) f.append(`v:${k}`, v);
  for (const a of input.attachments ?? []) {
    const bytes = Buffer.from(a.contentBase64!.replace(/\s+/g, ""), "base64");
    // Mailgun knows a file inside the html by its name.
    f.append(a.contentId ? "inline" : "attachment", new Blob([bytes], { type: a.contentType ?? "application/octet-stream" }), a.contentId ?? a.filename);
  }
  return f;
}

// Mailgun's errors: {message} as JSON, or a plain-text body ("Forbidden") on 401.
function failure(status: number, text: string) {
  let b: any = null;
  try {
    b = JSON.parse(text);
  } catch {}
  const said = typeof b?.message === "string" ? b.message : `HTTP ${status}: ${text.trim().slice(0, 200)}`;
  if (status === 429) return fail("rate_limited", said);
  if (status >= 500 || status < 300) return fail("upstream_unavailable", said);
  if (status === 401) return fail("unauthorized", said);
  if (status === 402) return fail("quota_exceeded", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", said);
  return fail("invalid_input", said);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.mailgun ?? {};
  for (const f of ["apiKey", "domain"] as const) if (!conn[f]) throw fail("unauthorized", `the mailgun connection has no ${f} field`);
  const region = (conn.region ?? "us").toLowerCase();
  if (!conn.apiBase && !REGIONS[region]) throw fail("invalid_input", `the mailgun connection's region must be us or eu, not ${conn.region}`);
  check(input);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "mailgun" };

  const base = (conn.apiBase ?? REGIONS[region]!).replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v3/${encodeURIComponent(conn.domain!)}/messages`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`api:${conn.apiKey}`).toString("base64")}` },
      body: form(input),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError")
      throw fail("timeout", "Mailgun did not answer in time: the e-mail may have been sent, and a retry of this step will not send it again");
    throw fail("upstream_unavailable", `Mailgun did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (res.status === 200) {
    let b: any = null;
    try {
      b = JSON.parse(text);
    } catch {}
    if (typeof b?.id === "string") return { status: "sent", id: b.id.replace(/^<|>$/g, ""), provider: "mailgun" };
  }
  throw failure(res.status, text);
}
