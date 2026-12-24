// recaptcha/verify@1: checks a Google reCAPTCHA token (v3 with score and action, or v2) with siteverify
// (POST {apiBase}/recaptcha/api/siteverify). A refused token, a score under minScore or another action is an answer
// ({ok: false, reasons}), not an error. The secret comes only from the step's recaptcha connection.

type Input = {
  token: string;
  remoteIp?: string;
  action?: string;
  expectedAction?: string;
  minScore?: number;
  hostname?: string;
};
type Ctx = { connections?: { recaptcha?: { secret?: string; apiBase?: string } } };
type Output = {
  ok: boolean;
  provider: "recaptcha";
  score?: number;
  action?: string;
  hostname?: string;
  challengeTs?: string;
  reasons: string[];
};

const TIMEOUT_MS = 10_000;
const BASE = "https://www.google.com";
const SECRET_CODES = ["missing-input-secret", "invalid-input-secret"];

// Errors raised before a byte left: the token is not spent. Any other lost answer may have spent it.
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

async function siteverify(base: string, form: URLSearchParams) {
  try {
    const res = await fetch(`${base}/recaptcha/api/siteverify`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {}
    return { status: res.status, body };
  } catch (e: any) {
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `reCAPTCHA could not be reached (${e.code})`);
    throw fail("timeout", `reCAPTCHA did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the token may be spent`);
  }
}

// What the node adds to Google's own verdict: the score threshold and the expected action.
function ownReasons(input: Input, body: any) {
  const reasons: string[] = [];
  const expected = input.expectedAction ?? input.action;
  if (input.minScore !== undefined && typeof body.score === "number" && body.score < input.minScore) reasons.push("score-below-threshold");
  if (expected && body.action !== expected) reasons.push("action-mismatch");
  if (input.hostname && body.hostname !== input.hostname) reasons.push("hostname-mismatch");
  return reasons;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.recaptcha;
  if (!conn?.secret) throw fail("unauthorized", "the recaptcha connection has no secret");
  if (input.minScore !== undefined && !(input.minScore >= 0 && input.minScore <= 1))
    throw fail("invalid_input", "minScore must be between 0 and 1");
  if (!input.token) return { ok: false, provider: "recaptcha", reasons: ["missing-input-response"] };

  const form = new URLSearchParams({ secret: conn.secret, response: input.token });
  if (input.remoteIp) form.set("remoteip", input.remoteIp);
  const { status, body } = await siteverify((conn.apiBase ?? BASE).replace(/\/+$/, ""), form);

  if (status === 429) throw fail("rate_limited", "reCAPTCHA: too many requests");
  if (status >= 500) throw fail("upstream_unavailable", `reCAPTCHA answered HTTP ${status}`);
  if (typeof body?.success !== "boolean") {
    if (status === 400) throw fail("invalid_input", "reCAPTCHA refused the request (HTTP 400)");
    throw fail("upstream_unavailable", `reCAPTCHA answered HTTP ${status} without a verdict`);
  }
  const codes: string[] = Array.isArray(body["error-codes"]) ? body["error-codes"].map(String) : [];
  if (codes.some((c) => SECRET_CODES.includes(c))) throw fail("unauthorized", `reCAPTCHA: ${codes.join(", ")}`);
  if (codes.includes("bad-request")) throw fail("invalid_input", "reCAPTCHA: bad-request");

  const reasons = body.success ? ownReasons(input, body) : codes.length ? codes : ["invalid-input-response"];
  const out: Output = { ok: reasons.length === 0, provider: "recaptcha", reasons };
  if (typeof body.score === "number") out.score = body.score;
  if (typeof body.action === "string" && body.action) out.action = body.action;
  if (typeof body.hostname === "string" && body.hostname) out.hostname = body.hostname;
  if (typeof body.challenge_ts === "string") out.challengeTs = body.challenge_ts;
  return out;
}
