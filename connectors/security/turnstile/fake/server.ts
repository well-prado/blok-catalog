// A fake Cloudflare Turnstile Siteverify on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and secret: bind them as the turnstile connection's apiBase and secret)
// Answers follow Siteverify's documented shape: {success, error-codes, challenge_ts, hostname, action, cdata}.
// Tokens: PASS_TOKEN passes once (action "signup", hostname "example.com"); USED_TOKEN is timeout-or-duplicate; any other
// is invalid-input-response. An idempotency_key seen before (with the same token) answers the
// verdict it got the first time.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_SECRET = "fake-turnstile-secret";
export const PASS_TOKEN = "pass-token";
export const USED_TOKEN = "used-token";
export const FAKE_TS = "2026-12-20T10:00:00.000Z";

export function startFakeTurnstile() {
  const seen = new Map<string, unknown>();
  const spent = new Set<string>();
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/turnstile/v0/siteverify") return new Response("not found", { status: 404 });
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    // Cloudflare keeps the first verdict for a key with the same token; the secret is part of the key here so a
    // test with a wrong secret is not answered from another test's cache.
    const key = form.get("idempotency_key") && `${form.get("idempotency_key")}|${form.get("response")}|${form.get("secret")}`;
    if (key && seen.has(key)) return Response.json(seen.get(key));
    let answer: Record<string, unknown>;
    if (!form.get("secret")) answer = { success: false, "error-codes": ["missing-input-secret"] };
    else if (form.get("secret") !== FAKE_SECRET) answer = { success: false, "error-codes": ["invalid-input-secret"] };
    else if (!form.get("response")) answer = { success: false, "error-codes": ["missing-input-response"] };
    else if (spent.has(form.get("response")!)) answer = { success: false, "error-codes": ["timeout-or-duplicate"] };
    else if (form.get("response") === PASS_TOKEN) {
      spent.add(PASS_TOKEN);
      answer = { success: true, "error-codes": [], challenge_ts: FAKE_TS, hostname: "example.com", action: "signup", cdata: "" };
    } else if (form.get("response") === USED_TOKEN) answer = { success: false, "error-codes": ["timeout-or-duplicate"] };
    else answer = { success: false, "error-codes": ["invalid-input-response"] };
    if (key) seen.set(key, answer);
    return Response.json(answer);
  });
  const reset = fake.reset;
  fake.reset = () => {
    reset();
    seen.clear();
    spent.clear();
  };
  return fake;
}

if (import.meta.main) {
  const fake = startFakeTurnstile();
  console.log(`fake Turnstile on ${fake.url}  (secret: ${FAKE_SECRET})`);
}
