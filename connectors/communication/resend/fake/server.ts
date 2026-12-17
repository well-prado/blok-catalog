// A fake Resend API (POST /emails) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the resend connection's apiBase and apiKey)
// Answers follow Resend's documented shape: 200 {id}, or {statusCode, name, message}. Idempotency-Key works as Resend
// documents it: the same key with the same body answers the first id and sends nothing; with another body, 409.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_API_KEY = "re_fake_test_key";

const refuse = (statusCode: number, name: string, message: string) =>
  Response.json({ statusCode, name, message }, { status: statusCode });

export function startFakeResend() {
  const sent: any[] = []; // the emails that went out: one per send, never one per request
  const keys = new Map<string, { body: string; id: string }>();
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/emails") return refuse(405, "method_not_allowed", "Method not allowed");
    const auth = req.headers.get("authorization");
    if (!auth) return refuse(401, "missing_api_key", "Missing API key in the authorization header.");
    if (auth !== `Bearer ${FAKE_API_KEY}`) return refuse(403, "invalid_api_key", "API key is invalid");
    const email = req.body ?? {};
    if (!email.from || !email.to || !email.subject) return refuse(422, "missing_required_field", "Missing a required field.");
    if (!String(email.from).includes("@")) return refuse(422, "validation_error", "Invalid `from` field.");
    const key = req.headers.get("idempotency-key");
    const seen = key ? keys.get(key) : undefined;
    if (seen && seen.body !== JSON.stringify(email))
      return refuse(409, "invalid_idempotent_request", "Same idempotency key used with a different request payload.");
    if (seen) return Response.json({ id: seen.id });
    const id = `fake-email-${sent.length + 1}`;
    sent.push(email);
    if (key) keys.set(key, { body: JSON.stringify(email), id });
    return Response.json({ id });
  });
  return { ...fake, sent, reset: () => (fake.reset(), (sent.length = 0), keys.clear()) };
}

if (import.meta.main) {
  const fake = startFakeResend();
  console.log(`fake Resend on ${fake.url}  (apiKey: ${FAKE_API_KEY})`);
}
