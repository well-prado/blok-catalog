// A fake Intercom REST API (POST /conversations) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the intercom connection's apiBase and accessToken)
// Answers follow Intercom's documented shapes: 200 with the user message ({type: "user_message", id, created_at, body,
// message_type, conversation_id}); errors {type: "error.list", request_id, errors: [{code, message}]}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-intercom-access-token";
export const KNOWN_CONTACT = "6762f0b81bb69f9f2193bb7b";
export const FAKE_TIME = 1_766_232_000;

export const errorList = (status: number, code: string, message: string) =>
  Response.json({ type: "error.list", request_id: "req_fake", errors: [{ code, message }] }, { status });

export function startFakeIntercom() {
  let next = 403918300;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/conversations") return errorList(404, "not_found", "Resource Not Found");
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return errorList(401, "unauthorized", "Access Token Invalid");
    if (!req.headers.get("intercom-version")) return errorList(400, "intercom_version_invalid", "Requested version is not valid");
    const { from, body } = req.body ?? {};
    if (!body) return errorList(400, "parameter_not_found", "body is required");
    if (!from?.id || from.id !== KNOWN_CONTACT) return errorList(404, "not_found", "User Not Found");
    const id = next++;
    return Response.json({
      type: "user_message",
      id: String(id),
      created_at: FAKE_TIME,
      body,
      message_type: "inapp",
      conversation_id: String(id + 1000),
    });
  });
}

if (import.meta.main) {
  const fake = startFakeIntercom();
  console.log(`fake Intercom on ${fake.url}  (accessToken: ${FAKE_TOKEN}, contact: ${KNOWN_CONTACT})`);
}
