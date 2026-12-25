// ses/send-email@1: sends one e-mail through Amazon SES v2 (POST /v2/email/outbound-emails), signed with SigV4.
// Keys come only from the step's `ses` connection. SES takes no idempotency key, so the e-mail goes out only on the
// step's first start (ctx.stepStarts 1, or null outside a run); a later start answers maybe_sent and sends nothing.
import { sign } from "../lib/sigv4";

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
  configurationSetName?: string;
};
type Conn = { accessKeyId?: string; secretAccessKey?: string; region?: string; sessionToken?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { ses?: Conn } };
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "ses" };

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

function body(input: Input) {
  const data = (Data: string) => ({ Data, Charset: "UTF-8" });
  return {
    FromEmailAddress: input.from,
    Destination: { ToAddresses: input.to, CcAddresses: input.cc, BccAddresses: input.bcc },
    ReplyToAddresses: input.replyTo ? [input.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: data(input.subject),
        Body: { Text: input.text !== undefined ? data(input.text) : undefined, Html: input.html !== undefined ? data(input.html) : undefined },
        Headers: input.headers && Object.entries(input.headers).map(([Name, Value]) => ({ Name, Value })),
        Attachments: input.attachments?.map((a) => ({
          FileName: a.filename,
          RawContent: a.contentBase64!.replace(/\s+/g, ""),
          ContentType: a.contentType ?? "application/octet-stream",
          ContentDisposition: a.contentId ? "INLINE" : "ATTACHMENT",
          ContentId: a.contentId,
        })),
      },
    },
    EmailTags: input.tags ? Object.entries(input.tags).map(([Name, Value]) => ({ Name, Value })) : undefined,
    ConfigurationSetName: input.configurationSetName,
  };
}

const AUTH = /^(UnrecognizedClient|InvalidSignature|IncompleteSignature|InvalidClientTokenId|ExpiredToken|MissingAuthenticationToken|SignatureDoesNotMatch)/;

// SES's error: the x-amzn-ErrorType header (or the body's __type/code) names it, the body's message says it.
function failure(status: number, headers: Headers, text: string) {
  let b: any = null;
  try {
    b = JSON.parse(text);
  } catch {}
  const type = String(headers.get("x-amzn-errortype") ?? b?.__type ?? b?.code ?? "").split(":")[0]!.split("#").pop()!;
  const said = `${type || `HTTP ${status}`}: ${b?.message ?? b?.Message ?? text.slice(0, 200)}`;
  if (status < 300) return fail("upstream_unavailable", `SES answered ${status} without a MessageId`);
  if (status === 429 || /^(TooManyRequests|Throttling)/.test(type)) return fail("rate_limited", said);
  if (status >= 500) return fail("upstream_unavailable", said);
  if (AUTH.test(type) || status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (/^LimitExceeded/.test(type)) return fail("quota_exceeded", said);
  if (/^(MessageRejected|MailFromDomainNotVerified|AccountSuspended|SendingPaused)/.test(type)) return fail("provider_rejected", said);
  if (status === 404 || /^NotFound/.test(type)) return fail("not_found", said);
  return fail("invalid_input", said);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.ses ?? {};
  for (const f of ["accessKeyId", "secretAccessKey", "region"] as const)
    if (!conn[f]) throw fail("unauthorized", `the ses connection has no ${f} field`);
  check(input);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "ses" };

  const base = (conn.apiBase ?? `https://email.${conn.region}.amazonaws.com`).replace(/\/+$/, "");
  const url = `${base}/v2/email/outbound-emails`;
  const payload = JSON.stringify(body(input));
  const headers = sign(
    { method: "POST", url, headers: { "content-type": "application/json" }, body: payload, region: conn.region!, service: "ses", date: new Date() },
    { accessKeyId: conn.accessKeyId!, secretAccessKey: conn.secretAccessKey!, sessionToken: conn.sessionToken },
  );
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { method: "POST", headers, body: payload, signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError")
      throw fail("timeout", "SES did not answer in time: the e-mail may have been sent, and a retry of this step will not send it again");
    throw fail("upstream_unavailable", `SES did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (res.status === 200) {
    let b: any = null;
    try {
      b = JSON.parse(text);
    } catch {}
    if (typeof b?.MessageId === "string") return { status: "sent", id: b.MessageId, provider: "ses" };
  }
  throw failure(res.status, res.headers, text);
}
