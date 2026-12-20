// A fake Vonage SMS API (POST /sms/json, form-encoded with api_key and api_secret) on the shared fake-http kit, for
// this connector's tests. Run alone: bun fake/server.ts   (prints the apiBase, key and secret to bind)
// Like Vonage, it answers HTTP 200 for every send it could read, with a status per message part:
// {"message-count", "messages": [{to, "message-id", status, "remaining-balance", "message-price", network}]}, and
// {status, "error-text"} on a part that failed ("0" is accepted; the codes are Vonage's documented ones).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_API_KEY = "a1b2c3d4";
export const FAKE_API_SECRET = "fake-vonage-secret";
export const BARRED_NUMBER = "+447700900007"; // status 7: Number Barred
export const NO_CREDIT_NUMBER = "+447700900009"; // status 9: Partner Quota Violation

const part = (to: string, status: string, errorText: string) => ({ to, status, "error-text": errorText });

export function startFakeVonage() {
  let next = 1;
  return startFakeHttp((req) => {
    if (req.path !== "/sms/json" || req.method !== "POST") return new Response("Not Found", { status: 404 });
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    const to = form.get("to") ?? "";
    const one = (m: object) => Response.json({ "message-count": "1", messages: [m] });
    if (!form.get("api_key") || !form.get("api_secret") || !form.get("from") || !to || !form.get("text"))
      return one(part(to, "2", "Missing params"));
    if (form.get("api_key") !== FAKE_API_KEY || form.get("api_secret") !== FAKE_API_SECRET)
      return one(part(to, "4", "Bad Credentials"));
    if (!/^\d{7,15}$/.test(to)) return one(part(to, "3", "Invalid to address"));
    if (`+${to}` === BARRED_NUMBER) return one(part(to, "7", "Number barred"));
    if (`+${to}` === NO_CREDIT_NUMBER) return one(part(to, "9", "Partner quota exceeded"));
    const text = form.get("text")!;
    const parts = Math.max(1, Math.ceil(text.length / (form.get("type") === "unicode" ? 70 : 160)));
    const messages = Array.from({ length: parts }, () => ({
      to,
      "message-id": `0C0000002${String(next++).padStart(7, "0")}`,
      status: "0",
      "remaining-balance": "15.53590000",
      "message-price": "0.03330000",
      network: "23410",
      ...(form.get("client-ref") ? { "client-ref": form.get("client-ref") } : {}),
    }));
    return Response.json({ "message-count": String(parts), messages });
  });
}

if (import.meta.main) {
  const fake = startFakeVonage();
  console.log(`fake Vonage on ${fake.url}  (apiKey: ${FAKE_API_KEY}, apiSecret: ${FAKE_API_SECRET})`);
}
