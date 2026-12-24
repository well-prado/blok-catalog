// hcaptcha/verify@1: checks an hCaptcha token with siteverify (POST {apiBase}/siteverify). A refused token, or an
// Enterprise risk score over maxScore, is an answer ({ok: false, reasons}), not an error. The secret comes only from
// the step's hcaptcha connection.

type Input = { token: string; remoteIp?: string; sitekey?: string; maxScore?: number; hostname?: string };
type Ctx = { connections?: { hcaptcha?: { secret?: string; apiBase?: string } } };
type Output = {
  ok: boolean;
  provider: "hcaptcha";
  score?: number;
  hostname?: string;
  challengeTs?: string;
  reasons: string[];
};

const TIMEOUT_MS = 10_000;
const BASE = "https://api.hcaptcha.com";
// The connection's secret is missing, wrong, or not the one of this sitekey.
const SECRET_CODES = ["missing-input-secret", "invalid-input-secret", "sitekey-secret-mismatch"];

// Errors raised before a byte left: the token is not spent. Any other lost answer may have spent it.
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

async function siteverify(base: string, form: URLSearchParams) {
  try {
    const res = await fetch(`${base}/siteverify`, {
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
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `hCaptcha could not be reached (${e.code})`);
    throw fail("timeout", `hCaptcha did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the token may be spent`);
  }
}

function ownReasons(input: Input, body: any) {
  const reasons: string[] = [];
  if (input.maxScore !== undefined && typeof body.score === "number" && body.score > input.maxScore) reasons.push("score-above-threshold");
  if (input.hostname && body.hostname !== input.hostname) reasons.push("hostname-mismatch");
  return reasons;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.hcaptcha;
  if (!conn?.secret) throw fail("unauthorized", "the hcaptcha connection has no secret");
  if (input.maxScore !== undefined && !(input.maxScore >= 0 && input.maxScore <= 1))
    throw fail("invalid_input", "maxScore must be between 0 and 1");
  if (!input.token) return { ok: false, provider: "hcaptcha", reasons: ["missing-input-response"] };

  const form = new URLSearchParams({ secret: conn.secret, response: input.token });
  if (input.remoteIp) form.set("remoteip", input.remoteIp);
  if (input.sitekey) form.set("sitekey", input.sitekey);
  const { status, body } = await siteverify((conn.apiBase ?? BASE).replace(/\/+$/, ""), form);

  if (status === 429) throw fail("rate_limited", "hCaptcha: too many requests");
  if (status >= 500) throw fail("upstream_unavailable", `hCaptcha answered HTTP ${status}`);
  if (typeof body?.success !== "boolean") {
    if (status === 400) throw fail("invalid_input", "hCaptcha refused the request (HTTP 400)");
    throw fail("upstream_unavailable", `hCaptcha answered HTTP ${status} without a verdict`);
  }
  const codes: string[] = Array.isArray(body["error-codes"]) ? body["error-codes"].map(String) : [];
  if (codes.some((c) => SECRET_CODES.includes(c))) throw fail("unauthorized", `hCaptcha: ${codes.join(", ")}`);
  if (codes.includes("bad-request")) throw fail("invalid_input", "hCaptcha: bad-request");

  const reasons = body.success ? ownReasons(input, body) : codes.length ? codes : ["invalid-input-response"];
  const out: Output = { ok: reasons.length === 0, provider: "hcaptcha", reasons };
  if (typeof body.score === "number") out.score = body.score;
  if (typeof body.hostname === "string" && body.hostname) out.hostname = body.hostname;
  if (typeof body.challenge_ts === "string") out.challengeTs = body.challenge_ts;
  return out;
}
