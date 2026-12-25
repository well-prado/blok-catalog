// sns/send-sms@1: sends an SMS through Amazon SNS (Query API Action=Publish with PhoneNumber), signed with SigV4 by
// ./sigv4.ts (no SDK). Implements sms/send@1. Credentials come only from the step's `sns` connection. SNS takes no
// idempotency key for an SMS publish, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after
// it began) sends nothing and answers maybe_sent (id: the step key, as SNS gave no MessageId).
import { signV4 } from "./sigv4.ts";

type Input = {
  to: string;
  text: string;
  sender?: string;
  smsType?: "Transactional" | "Promotional";
  originationNumber?: string;
};
type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: {
    sns?: { accessKeyId?: string; secretAccessKey?: string; sessionToken?: string; region?: string; apiBase?: string };
  };
};
type Output = { status: "sent" | "maybe_sent"; provider: "sns"; to: string; id: string };

const TIMEOUT_MS = 10_000;
const E164 = /^\+[1-9]\d{6,14}$/;
const SENDER = /^(?=.*[A-Za-z])[A-Za-z0-9-]{1,11}$/;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const UNAUTHORIZED = ["InvalidClientTokenId", "SignatureDoesNotMatch", "ExpiredToken", "IncompleteSignature", "MissingAuthenticationToken", "UnrecognizedClientException", "InvalidSecurity"];
const FORBIDDEN = ["AuthorizationError", "AccessDenied", "AccessDeniedException", "OptInRequired"];
const INVALID = ["InvalidParameter", "InvalidParameterValue", "InvalidParameterCombination", "ValidationError", "MissingParameter", "MalformedQueryString", "InvalidAction"];

// A fetch that got no answer: a timeout, or no connection at all. Either way the message may have gone out.
export function networkError(e: any) {
  if (e?.name === "TimeoutError") return fail("timeout", "SNS did not answer in time; the message may have been sent");
  return fail("upstream_unavailable", `SNS did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the message may have been sent`);
}

const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return m ? m[1]!.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&") : undefined;
};

function snsError(status: number, xml: string) {
  const code = tag(xml, "Code");
  const said = code ? `${tag(xml, "Message") ?? "refused"} (SNS ${code})` : `HTTP ${status} from SNS`;
  if (code && /Throttl/.test(code)) return fail("rate_limited", said);
  if (code && UNAUTHORIZED.includes(code)) return fail("unauthorized", said);
  if (code && FORBIDDEN.includes(code)) return fail("forbidden", said);
  if (code && INVALID.includes(code)) return fail("invalid_input", said);
  if (status === 429) return fail("rate_limited", said);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", said);
  if (status >= 400 && status < 500) return fail("provider_rejected", said);
  return fail("upstream_unavailable", `${said}; the message may have been sent`);
}

function body(input: Input) {
  const form = new URLSearchParams({ Action: "Publish", Version: "2010-03-31", PhoneNumber: input.to, Message: input.text });
  const attrs: [string, string | undefined][] = [
    ["AWS.SNS.SMS.SenderID", input.sender],
    ["AWS.SNS.SMS.SMSType", input.smsType],
    ["AWS.MM.SMS.OriginationNumber", input.originationNumber],
  ];
  let n = 0;
  for (const [name, value] of attrs) {
    if (!value) continue;
    n++;
    form.set(`MessageAttributes.entry.${n}.Name`, name);
    form.set(`MessageAttributes.entry.${n}.Value.DataType`, "String");
    form.set(`MessageAttributes.entry.${n}.Value.StringValue`, value);
  }
  return form.toString();
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.sns;
  if (!conn?.accessKeyId || !conn.secretAccessKey || !conn.region)
    throw fail("unauthorized", "the sns connection needs accessKeyId, secretAccessKey and region");
  if (!E164.test(input.to)) throw fail("invalid_input", "to must be a phone number in E.164, e.g. +5511999990000");
  if (input.sender && !SENDER.test(input.sender))
    throw fail("invalid_input", "sender must be 1 to 11 letters, digits or hyphens, with at least one letter");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", provider: "sns", to: input.to, id: ctx.stepKey ?? crypto.randomUUID() };

  const url = `${(conn.apiBase ?? `https://sns.${conn.region}.amazonaws.com`).replace(/\/+$/, "")}/`;
  const payload = body(input);
  const headers = signV4({
    method: "POST",
    url,
    headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
    body: payload,
    service: "sns",
    region: conn.region,
    accessKeyId: conn.accessKeyId,
    secretAccessKey: conn.secretAccessKey,
    sessionToken: conn.sessionToken,
  });
  delete headers.host; // fetch sets it from the URL, the same value that was signed
  let status: number;
  let text: string;
  try {
    const res = await fetch(url, { method: "POST", headers, body: payload, signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = res.status;
    text = await res.text();
  } catch (e) {
    throw networkError(e);
  }
  const id = status >= 200 && status < 300 ? tag(text, "MessageId") : undefined;
  if (id) return { status: "sent", provider: "sns", to: input.to, id };
  if (status >= 200 && status < 300) throw fail("upstream_unavailable", "SNS answered without a MessageId; the message may have been sent");
  throw snsError(status, text);
}
