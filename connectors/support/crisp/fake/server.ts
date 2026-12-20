// A fake Crisp REST API v1 (send a message in a conversation) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and plugin token: bind them as the crisp connection's apiBase, identifier, key)
// Answers follow Crisp's documented shape: {error: false, reason: "dispatched", data: {fingerprint}} with 202, and
// {error: true, reason, data: {}} on failure.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_IDENTIFIER = "fake-crisp-identifier";
export const FAKE_KEY = "fake-crisp-plugin-key";
export const WEBSITE = "8c842203-7ed8-4e29-a608-7cf78a7d2fcc";
export const SESSION = "session_700c65e1-85e2-465a-b9ac-ecb5ec2c9881";

export const crispError = (status: number, reason: string) => Response.json({ error: true, reason, data: {} }, { status });

export function startFakeCrisp() {
  let fingerprint = 163408442286218;
  return startFakeHttp((req) => {
    const m = /^\/v1\/website\/([^/]+)\/conversation\/([^/]+)\/message$/.exec(req.path);
    if (!m || req.method !== "POST") return crispError(404, "route_not_found");
    if (req.headers.get("authorization") !== `Basic ${btoa(`${FAKE_IDENTIFIER}:${FAKE_KEY}`)}`) return crispError(401, "invalid_session");
    if (req.headers.get("x-crisp-tier") !== "plugin") return crispError(403, "not_allowed");
    if (m[1] !== WEBSITE) return crispError(404, "website_not_found");
    if (m[2] !== SESSION) return crispError(404, "session_not_found");
    const { type, from, origin, content } = req.body ?? {};
    if (!["text", "note"].includes(type) || !["operator", "user"].includes(from) || !origin || !content) return crispError(400, "invalid_data");
    return Response.json({ error: false, reason: "dispatched", data: { fingerprint: fingerprint++ } }, { status: 202 });
  });
}

if (import.meta.main) {
  const fake = startFakeCrisp();
  console.log(`fake Crisp on ${fake.url}  (identifier: ${FAKE_IDENTIFIER}, key: ${FAKE_KEY}, website: ${WEBSITE}, session: ${SESSION})`);
}
