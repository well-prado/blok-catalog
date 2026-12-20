// A fake hCaptcha siteverify on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and secret: bind them as the hcaptcha connection's apiBase and secret)
// Answers follow siteverify's documented shape: {success, challenge_ts, hostname, credit?, score?, error-codes?}.
// The secret is hCaptcha's published test secret and SITEKEY its test site key; PASS_TOKEN passes (no score),
// RISKY_TOKEN passes with an Enterprise risk score of 0.8, USED_TOKEN is invalid-or-already-seen-response, any other
// is invalid-input-response. Another sitekey answers sitekey-secret-mismatch.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_SECRET = "0x0000000000000000000000000000000000000000";
export const SITEKEY = "10000000-ffff-ffff-ffff-000000000001";
export const PASS_TOKEN = "10000000-aaaa-bbbb-cccc-000000000001";
export const RISKY_TOKEN = "risky-token";
export const USED_TOKEN = "used-token";
export const FAKE_TS = "2026-12-20T10:00:00.000000Z";

const passed = (extra: object = {}) => ({ success: true, challenge_ts: FAKE_TS, hostname: "example.com", credit: false, ...extra });

export function startFakeHcaptcha() {
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/siteverify") return new Response("not found", { status: 404 });
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    if (!form.get("secret")) return Response.json({ success: false, "error-codes": ["missing-input-secret"] });
    if (form.get("secret") !== FAKE_SECRET) return Response.json({ success: false, "error-codes": ["invalid-input-secret"] });
    if (form.has("sitekey") && form.get("sitekey") !== SITEKEY) return Response.json({ success: false, "error-codes": ["sitekey-secret-mismatch"] });
    switch (form.get("response")) {
      case PASS_TOKEN:
        return Response.json(passed());
      case RISKY_TOKEN:
        return Response.json(passed({ score: 0.8, score_reason: ["unusual traffic"] }));
      case USED_TOKEN:
        return Response.json({ success: false, "error-codes": ["invalid-or-already-seen-response"] });
      case "":
      case null:
        return Response.json({ success: false, "error-codes": ["missing-input-response"] });
      default:
        return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    }
  });
}

if (import.meta.main) {
  const fake = startFakeHcaptcha();
  console.log(`fake hCaptcha on ${fake.url}  (secret: ${FAKE_SECRET})`);
}
