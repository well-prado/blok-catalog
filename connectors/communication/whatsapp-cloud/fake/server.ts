// A fake WhatsApp Business Cloud API (POST /<version>/<phoneNumberId>/messages) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints the apiBase, token and phone number id to bind)
// Answers follow the Graph API's documented shapes: {messaging_product, contacts, messages} or {success} on 2xx, and
// {error: {message, type, code, error_subcode?, error_data?, fbtrace_id}} on failure (rate limits come as HTTP 400
// with a throttling code as often as 429, so a test scripts them).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-whatsapp-access-token";
export const FAKE_PHONE_NUMBER_ID = "100000000000001";
export const API_VERSION = "v27.0";
export const FAKE_APP_SECRET = "fake-whatsapp-app-secret";
export const UNKNOWN_RECIPIENT = "15550000404"; // not in the test number's allowed recipients
export const TEMPLATE = { name: "hello_world", language: "en_US" }; // the one approved template

const graphError = (status: number, code: number, message: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error: { message, type: "OAuthException", code, fbtrace_id: "AfakeTraceId", ...extra } }, { status });

export function startFakeWhatsApp() {
  let next = 1;
  return startFakeHttp((req) => {
    const m = /^\/(v\d+\.\d+)\/([^/]+)\/messages$/.exec(req.path);
    if (!m || req.method !== "POST") return graphError(400, 2500, `Unknown path components: ${req.path}`);
    const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    if (!token) return graphError(400, 2500, "An active access token must be used to query information about the current user.");
    // Graph quotes a token it cannot parse back in its message: the handler must never pass that on.
    if (token !== FAKE_TOKEN) return graphError(401, 190, `Malformed access token ${token}`);
    if (m[2] !== FAKE_PHONE_NUMBER_ID)
      return graphError(
        400,
        100,
        `Unsupported post request. Object with ID '${m[2]}' does not exist, cannot be loaded due to missing permissions, or does not support this operation.`,
        { type: "GraphMethodException", error_subcode: 33 },
      );
    const b = req.body ?? {};
    if (b.messaging_product !== "whatsapp") return graphError(400, 100, "(#100) The parameter messaging_product is required.");

    if (b.status === "read") {
      if (!String(b.message_id ?? "").startsWith("wamid.")) return graphError(400, 100, "(#100) Invalid parameter");
      return Response.json({ success: true });
    }
    if (!b.to) return graphError(400, 100, "(#100) The parameter to is required.");
    if (String(b.to).replace(/\D/g, "") === UNKNOWN_RECIPIENT)
      return graphError(400, 131030, "(#131030) Recipient phone number not in allowed list", {
        error_data: { messaging_product: "whatsapp", details: "Recipient phone number not in allowed list: Add recipient phone number to recipient list and try again." },
      });
    if (b.type === "text" && !b.text?.body) return graphError(400, 100, "(#100) The parameter text['body'] is required.");
    if (b.type === "template" && (b.template?.name !== TEMPLATE.name || b.template?.language?.code !== TEMPLATE.language))
      return graphError(404, 132001, "(#132001) Template name does not exist in the translation", {
        error_data: { messaging_product: "whatsapp", details: `template name (${b.template?.name}) does not exist in ${b.template?.language?.code}` },
      });
    if (b.type !== "text" && b.type !== "template") return graphError(400, 100, "(#100) Param type must be one of {TEXT, TEMPLATE, ...}");
    return Response.json({
      messaging_product: "whatsapp",
      contacts: [{ input: b.to, wa_id: String(b.to).replace(/\D/g, "") }],
      messages: [{ id: `wamid.FAKE${next++}`, ...(b.type === "template" ? { message_status: "accepted" } : {}) }],
    });
  });
}

// What Meta puts in X-Hub-Signature-256 for a webhook body: sha256=<hex HMAC-SHA256 of the raw body, keyed by the
// app secret>. WebCrypto here, so the tests do not check the handler's node:crypto against itself.
export async function signWebhook(body: string, appSecret: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return `sha256=${[...mac].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

if (import.meta.main) {
  const fake = startFakeWhatsApp();
  console.log(`fake WhatsApp Cloud API: apiBase ${fake.url}/${API_VERSION}  accessToken ${FAKE_TOKEN}  phoneNumberId ${FAKE_PHONE_NUMBER_ID}`);
}
