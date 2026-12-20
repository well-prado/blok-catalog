// A fake Zenvia API v2 (POST /v2/channels/sms/messages and /v2/channels/whatsapp/messages) on the shared fake-http
// kit, for this connector's tests. Run alone: bun fake/server.ts   (prints the apiBase and token to bind)
// Answers follow Zenvia's shapes: 200 with the message ({id, from, to, direction, channel, contents, timestamp}), or
// {code, message, details?} on failure.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-zenvia-api-token";
export const UNKNOWN_TEMPLATE = "00000000-0000-0000-0000-000000000404";
export const FAKE_TIMESTAMP = "2026-12-20T12:00:00.000Z";

const zenviaError = (status: number, code: string, message: string, details?: { code: string; path: string; message: string }[]) =>
  Response.json(details ? { code, message, details } : { code, message }, { status });

export function startFakeZenvia() {
  let next = 1;
  return startFakeHttp((req) => {
    const m = /^\/v2\/channels\/(sms|whatsapp)\/messages$/.exec(req.path);
    if (!m || req.method !== "POST") return zenviaError(404, "NOT_FOUND", "Resource not found");
    if (req.headers.get("x-api-token") !== FAKE_TOKEN) return zenviaError(401, "UNAUTHORIZED", "Invalid API token");
    const { from, to, contents } = req.body ?? {};
    const content = Array.isArray(contents) ? contents[0] : undefined;
    if (!from || !to || !/^\d{8,15}$/.test(String(to)) || !content)
      return zenviaError(400, "VALIDATION_ERROR", "Validation error", [{ code: "INVALID", path: "to", message: "must be a phone number" }]);
    if (m[1] === "sms" && (content.type !== "text" || !content.text))
      return zenviaError(400, "VALIDATION_ERROR", "Validation error", [{ code: "REQUIRED", path: "contents[0].text", message: "is required" }]);
    if (m[1] === "whatsapp") {
      if (content.type !== "template" || !content.templateId)
        return zenviaError(400, "VALIDATION_ERROR", "Validation error", [{ code: "REQUIRED", path: "contents[0].templateId", message: "is required" }]);
      if (content.templateId === UNKNOWN_TEMPLATE) return zenviaError(404, "TEMPLATE_NOT_FOUND", "Template not found");
    }
    const id = `00000000-0000-0000-0000-${String(next++).padStart(12, "0")}`;
    return Response.json({ id, from, to, direction: "OUT", channel: m[1], contents, timestamp: FAKE_TIMESTAMP });
  });
}

if (import.meta.main) {
  const fake = startFakeZenvia();
  console.log(`fake Zenvia on ${fake.url}/v2  (token: ${FAKE_TOKEN})`);
}
