// turnstile/verify@1: checks a Cloudflare Turnstile token with Siteverify (POST {apiBase}/turnstile/v0/siteverify).
// A refused token is an answer ({ok: false, reasons}), not an error. The secret comes only from the step's turnstile
// connection. ctx.stepKey, turned into a UUID, goes as Siteverify's idempotency_key, so a retried step gets the same
// verdict for the same token instead of "timeout-or-duplicate".
import { createHash } from "node:crypto";

type Input = { token: string; remoteIp?: string; action?: string; hostname?: string };
type Ctx = { stepKey?: string | null; connections?: { turnstile?: { secret?: string; apiBase?: string } } };
type Output = {
  ok: boolean;
  provider: "turnstile";
  action?: string;
  hostname?: string;
  challengeTs?: string;
  reasons: string[];
};

const TIMEOUT_MS = 10_000;
const BASE = "https://challenges.cloudflare.com";
// Codes that say the connection's secret is wrong, not the visitor's token.
const SECRET_CODES = ["missing-input-secret", "invalid-input-secret"];

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// A name-based UUID (version 5 layout over SHA-1): the same stepKey always gives the same key.
function uuidOf(name: string) {
  const h = createHash("sha1").update(`blok-step:${name}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

async function siteverify(base: string, form: URLSearchParams) {
  try {
    const res = await fetch(`${base}/turnstile/v0/siteverify`, {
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
    if (e?.name === "TimeoutError") throw fail("timeout", "Turnstile did not answer in time; the token may be spent");
    throw fail("upstream_unavailable", `Turnstile could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.turnstile;
  if (!conn?.secret) throw fail("unauthorized", "the turnstile connection has no secret");
  if (!input.token) return { ok: false, provider: "turnstile", reasons: ["missing-input-response"] };

  const form = new URLSearchParams({ secret: conn.secret, response: input.token });
  if (input.remoteIp) form.set("remoteip", input.remoteIp);
  if (ctx.stepKey) form.set("idempotency_key", uuidOf(ctx.stepKey));
  const { status, body } = await siteverify((conn.apiBase ?? BASE).replace(/\/+$/, ""), form);

  if (status === 429) throw fail("rate_limited", "Turnstile: too many requests");
  if (status >= 500) throw fail("upstream_unavailable", `Turnstile answered HTTP ${status}`);
  if (typeof body?.success !== "boolean") {
    if (status === 400) throw fail("invalid_input", "Turnstile refused the request (HTTP 400)");
    throw fail("upstream_unavailable", `Turnstile answered HTTP ${status} without a verdict`);
  }
  const codes: string[] = Array.isArray(body["error-codes"]) ? body["error-codes"].map(String) : [];
  if (codes.some((c) => SECRET_CODES.includes(c))) throw fail("unauthorized", `Turnstile: ${codes.join(", ")}`);
  if (codes.includes("internal-error")) throw fail("upstream_unavailable", "Turnstile: internal-error");
  if (codes.includes("bad-request")) throw fail("invalid_input", "Turnstile: bad-request");

  const reasons = body.success ? [] : codes.length ? codes : ["invalid-input-response"];
  if (body.success && input.action && body.action !== input.action) reasons.push("action-mismatch");
  if (body.success && input.hostname && body.hostname !== input.hostname) reasons.push("hostname-mismatch");
  const out: Output = { ok: reasons.length === 0, provider: "turnstile", reasons };
  if (typeof body.action === "string" && body.action) out.action = body.action;
  if (typeof body.hostname === "string" && body.hostname) out.hostname = body.hostname;
  if (typeof body.challenge_ts === "string") out.challengeTs = body.challenge_ts;
  return out;
}
