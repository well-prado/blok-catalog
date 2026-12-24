// vonage/send-sms@1: sends an SMS through Vonage's SMS API (POST <apiBase>/sms/json, form-encoded). Implements sms/send@1.
// The key and secret come only from the step's `vonage` connection. Vonage answers HTTP 200 for a send it could read,
// with a status per message part; each documented status maps to a common error code. Vonage takes no idempotency key,
// so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers
// maybe_sent. client-ref carries ctx.stepKey, so the delivery receipts name the step that sent them.

type Input = { to: string; text: string; sender?: string };
type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { vonage?: { apiKey?: string; apiSecret?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; provider: "vonage"; to: string; id: string; parts?: number };

const TIMEOUT_MS = 10_000;
const E164 = /^\+[1-9]\d{6,14}$/;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Vonage's documented per-message status codes (0 is accepted).
const STATUS: Record<string, string> = {
  "1": "rate_limited", // Throttled
  "2": "invalid_input", // Missing Parameters
  "3": "invalid_input", // Invalid Parameters
  "4": "unauthorized", // Invalid Credentials
  "5": "upstream_unavailable", // Internal Error
  "6": "invalid_input", // Invalid Message
  "7": "provider_rejected", // Number Barred
  "8": "forbidden", // Partner Account Barred
  "9": "quota_exceeded", // Partner Quota Violation
  "10": "rate_limited", // Too Many Existing Binds
  "11": "forbidden", // Account Not Enabled For HTTP
  "12": "invalid_input", // Message Too Long
  "14": "unauthorized", // Invalid Signature
  "15": "invalid_input", // Invalid Sender Address
  "22": "invalid_input", // Invalid Network Code
  "23": "invalid_input", // Invalid Callback URL
  "29": "forbidden", // Non-Whitelisted Destination (a demo account)
  "32": "unauthorized", // Signature And API Secret Disallowed
  "33": "provider_rejected", // Number De-activated
};

// A fetch that got no answer: a timeout, or no connection at all. Either way the message may have gone out.
export function networkError(e: any) {
  if (e?.name === "TimeoutError") return fail("timeout", "Vonage did not answer in time; the message may have been sent");
  return fail("upstream_unavailable", `Vonage did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the message may have been sent`);
}

function httpError(status: number) {
  if (status === 401) return fail("unauthorized", `Vonage refused the credentials (HTTP ${status})`);
  if (status === 403) return fail("forbidden", `HTTP ${status} from Vonage`);
  if (status === 429) return fail("rate_limited", `HTTP ${status} from Vonage`);
  if (status >= 400 && status < 500) return fail("invalid_input", `HTTP ${status} from Vonage`);
  return fail("upstream_unavailable", `HTTP ${status} from Vonage; the message may have been sent`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.vonage;
  if (!conn?.apiKey || !conn.apiSecret) throw fail("unauthorized", "the vonage connection needs apiKey and apiSecret");
  if (!E164.test(input.to)) throw fail("invalid_input", "to must be a phone number in E.164, e.g. +447700900000");
  if (!input.sender) throw fail("invalid_input", "Vonage needs sender: a number or an alphanumeric sender id");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", provider: "vonage", to: input.to, id: ctx.stepKey ?? crypto.randomUUID() };

  const form = new URLSearchParams({
    api_key: conn.apiKey,
    api_secret: conn.apiSecret,
    from: input.sender.replace(/^\+(?=\d+$)/, ""),
    to: input.to.slice(1),
    text: input.text,
  });
  if (/[^\x00-\x7f]/.test(input.text)) form.set("type", "unicode");
  if (ctx.stepKey) form.set("client-ref", ctx.stepKey.slice(0, 100));
  const base = (conn.apiBase ?? "https://rest.nexmo.com").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/sms/json`, { method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = res.status;
    text = await res.text();
  } catch (e) {
    throw networkError(e);
  }
  if (status < 200 || status >= 300) throw httpError(status);
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const messages: any[] = Array.isArray(body?.messages) ? body.messages : [];
  if (!messages.length) throw fail("upstream_unavailable", "Vonage answered without messages; the message may have been sent");
  const bad = messages.findIndex((m) => String(m?.status) !== "0");
  if (bad >= 0) {
    const code = String(messages[bad]?.status);
    const said = typeof messages[bad]?.["error-text"] === "string" ? messages[bad]["error-text"] : "refused";
    const sentBefore = bad > 0 ? `; parts 1 to ${bad} of ${messages.length} were sent` : "";
    throw fail(STATUS[code] ?? "provider_rejected", `${said} (Vonage status ${code})${sentBefore}`);
  }
  return { status: "sent", provider: "vonage", to: input.to, id: String(messages[0]["message-id"]), parts: messages.length };
}
