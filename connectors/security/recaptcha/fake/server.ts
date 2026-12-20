// A fake Google reCAPTCHA siteverify on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and secret: bind them as the recaptcha connection's apiBase and secret)
// Answers follow siteverify's documented shape: {success, score?, action?, challenge_ts, hostname, error-codes?}.
// Tokens: HUMAN_TOKEN is v3 with score 0.9, action "login"; BOT_TOKEN is v3 with score 0.1, action "login"; V2_TOKEN
// passes with no score or action; USED_TOKEN is timeout-or-duplicate; any other is invalid-input-response.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_SECRET = "fake-recaptcha-secret";
export const HUMAN_TOKEN = "human-token";
export const BOT_TOKEN = "bot-token";
export const V2_TOKEN = "v2-token";
export const USED_TOKEN = "used-token";
export const FAKE_TS = "2026-12-20T10:00:00Z";

const v3 = (score: number) => ({ success: true, score, action: "login", challenge_ts: FAKE_TS, hostname: "example.com" });

export function startFakeRecaptcha() {
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/recaptcha/api/siteverify") return new Response("not found", { status: 404 });
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    if (!form.get("secret")) return Response.json({ success: false, "error-codes": ["missing-input-secret"] });
    if (form.get("secret") !== FAKE_SECRET) return Response.json({ success: false, "error-codes": ["invalid-input-secret"] });
    switch (form.get("response")) {
      case HUMAN_TOKEN:
        return Response.json(v3(0.9));
      case BOT_TOKEN:
        return Response.json(v3(0.1));
      case V2_TOKEN:
        return Response.json({ success: true, challenge_ts: FAKE_TS, hostname: "example.com" });
      case USED_TOKEN:
        return Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
      case "":
      case null:
        return Response.json({ success: false, "error-codes": ["missing-input-response"] });
      default:
        return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    }
  });
}

if (import.meta.main) {
  const fake = startFakeRecaptcha();
  console.log(`fake reCAPTCHA on ${fake.url}  (secret: ${FAKE_SECRET})`);
}
