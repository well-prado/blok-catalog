// A fake Expo push API (POST /--/api/v2/push/send) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and access token: bind them as the expo connection's apiBase and accessToken)
// Answers follow Expo's documented shape: {data: [ticket, ..]} in the order of the messages, a ticket being
// {status: "ok", id} or {status: "error", message, details: {error}}; a refused request is {errors: [{code, message}]}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_ACCESS_TOKEN = "fake-expo-access";
export const UNREGISTERED = "ExponentPushToken[gone-device]"; // an app that was uninstalled: DeviceNotRegistered
export const TOO_BIG = "ExponentPushToken[too-big]"; // answers MessageTooBig, a ticket error that is not about the token
export const PATH = "/--/api/v2/push/send";

const refuse = (status: number, code: string, message: string) => Response.json({ errors: [{ code, message }] }, { status });

export function startFakeExpo() {
  let nextId = 1;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== PATH) return refuse(404, "NOT_FOUND", "Not found");
    const auth = req.headers.get("authorization");
    if (auth && auth !== `Bearer ${FAKE_ACCESS_TOKEN}`) return refuse(401, "UNAUTHORIZED", "The bearer token is invalid.");
    const messages = Array.isArray(req.body) ? req.body : [req.body];
    if (messages.length > 100) return refuse(400, "PUSH_TOO_MANY_NOTIFICATIONS", "You are trying to send more than 100 push notifications in one request");
    if (messages.some((m: any) => typeof m?.to !== "string")) return refuse(400, "VALIDATION_ERROR", '"to" is required');
    const data = messages.map((m: any) => {
      if (m.to === UNREGISTERED)
        return { status: "error", message: `"${m.to}" is not a registered push notification recipient`, details: { error: "DeviceNotRegistered" } };
      if (m.to === TOO_BIG) return { status: "error", message: "Message too big", details: { error: "MessageTooBig" } };
      return { status: "ok", id: `0000000-ticket-${nextId++}` };
    });
    return Response.json({ data });
  });
}

if (import.meta.main) {
  const fake = startFakeExpo();
  console.log(`fake Expo push API on ${fake.url}  (accessToken: ${FAKE_ACCESS_TOKEN})`);
}
