// A fake Twilio REST API (POST /2010-04-01/Accounts/<AccountSid>/Messages.json) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints the apiBase, account sid and auth token to bind)
// Answers follow Twilio's documented shapes: 201 with the Message resource, or {code, message, more_info, status} on
// failure. The "To" numbers are Twilio's own magic test numbers, which answer the same errors with test credentials.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_ACCOUNT_SID = `AC${"0".repeat(31)}1`;
export const FAKE_AUTH_TOKEN = "fake-twilio-auth-token";
export const INVALID_NUMBER = "+15005550001"; // 21211: not a valid phone number
export const BLOCKED_NUMBER = "+15005550004"; // 21610: the recipient replied STOP
export const FAKE_DATE = "Thu, 17 Dec 2026 12:00:00 +0000";

const twilioError = (status: number, code: number, message: string) =>
  Response.json({ code, message, more_info: `https://www.twilio.com/docs/errors/${code}`, status }, { status });

export function startFakeTwilio() {
  let next = 1;
  return startFakeHttp((req) => {
    const m = /^\/2010-04-01\/Accounts\/([^/]+)\/Messages\.json$/.exec(req.path);
    if (!m || req.method !== "POST") return twilioError(404, 20404, `The requested resource ${req.path} was not found`);
    const [user, pass] = atob(/^Basic (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "").split(":");
    if (user !== FAKE_ACCOUNT_SID || pass !== FAKE_AUTH_TOKEN || m[1] !== user) return twilioError(401, 20003, "Authenticate");
    if (!(req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded"))
      return twilioError(400, 21604, "A 'To' phone number is required.");
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    const to = form.get("To");
    const from = form.get("From");
    const service = form.get("MessagingServiceSid");
    if (!to) return twilioError(400, 21604, "A 'To' phone number is required.");
    if (!from && !service) return twilioError(400, 21603, "A 'From' or 'MessagingServiceSid' parameter is required to send a message");
    if (!form.get("Body")) return twilioError(400, 21602, "Message body is required.");
    if (to === INVALID_NUMBER || !/^\+\d{8,15}$/.test(to)) return twilioError(400, 21211, `Invalid 'To' Phone Number: ${to}`);
    if (to === BLOCKED_NUMBER) return twilioError(400, 21610, "Attempt to send to unsubscribed recipient");
    const sid = `SM${String(next++).padStart(32, "0")}`;
    return Response.json(
      {
        account_sid: user,
        api_version: "2010-04-01",
        body: form.get("Body"),
        date_created: FAKE_DATE,
        direction: "outbound-api",
        from,
        messaging_service_sid: service,
        num_segments: "1",
        sid,
        status: service ? "accepted" : "queued",
        to,
        uri: `/2010-04-01/Accounts/${user}/Messages/${sid}.json`,
      },
      { status: 201 },
    );
  });
}

// What Twilio puts in X-Twilio-Signature: base64 HMAC-SHA1, keyed by the auth token, of the full URL followed by each
// POST parameter's name and value, sorted by name. WebCrypto here, so the tests do not check the handler's
// node:crypto against itself.
export async function signWebhook(url: string, params: Record<string, string>, authToken: string) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, enc.encode(data))).toString("base64");
}

if (import.meta.main) {
  const fake = startFakeTwilio();
  console.log(`fake Twilio on ${fake.url}  (accountSid ${FAKE_ACCOUNT_SID}, authToken ${FAKE_AUTH_TOKEN})`);
}
