// A fake SendGrid v3 POST /v3/mail/send on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the sendgrid connection's apiBase and apiKey)
// Answers follow SendGrid's shape: 202 with no body and the id in X-Message-Id; errors {errors: [{message, field, help}]}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-sendgrid-api-key";
export const UNVERIFIED_FROM = "nobody@unverified.example";

const refuse = (status: number, message: string, field: string | null = null) =>
  Response.json({ errors: [{ message, field, help: null }] }, { status });

export function startFakeSendGrid() {
  let next = 1;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/v3/mail/send") return refuse(404, "Not Found");
    const auth = req.headers.get("authorization");
    if (!auth) return refuse(401, "Permission denied, wrong credentials");
    if (auth !== `Bearer ${FAKE_KEY}`) return refuse(401, "The provided authorization grant is invalid, expired, or revoked");
    const b = req.body ?? {};
    if (!b.personalizations?.[0]?.to?.length) return refuse(400, "The to array is required for all personalization objects, and must have at least one email object with a valid email address.", "personalizations.0.to");
    if (!b.from?.email) return refuse(400, "The from object must be provided for every email send. It is an object that requires the email parameter, but may also contain a name parameter.", "from");
    if (!b.content?.length) return refuse(400, "Unless a valid template_id is provided, the content parameter is required.", "content");
    if (b.content.length === 2 && b.content[0].type !== "text/plain") return refuse(400, "If present, text/plain content must be first, followed by any other content.", "content");
    if (b.from.email === UNVERIFIED_FROM)
      return refuse(403, "The from address does not match a verified Sender Identity. Mail cannot be sent until this error is resolved.", "from");
    return new Response(null, { status: 202, headers: { "x-message-id": `fakeSgMsg${String(next++).padStart(4, "0")}` } });
  });
}

if (import.meta.main) {
  const fake = startFakeSendGrid();
  console.log(`fake SendGrid on ${fake.url}  (apiKey: ${FAKE_KEY})`);
}
