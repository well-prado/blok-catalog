// A fake Open Exchange Rates API (GET /api/latest.json) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and App ID: bind them as the openexchangerates connection's apiBase and appId)
// Answers follow the documented shape: {disclaimer, license, timestamp, base, rates}, written as raw text so a rate
// keeps the digits a test gives it; failures are {error: true, status, message, description}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_APP_ID = "fake-oxr-app-id";
export const FAKE_TIMESTAMP = 1_766_221_200; // 2025-12-20T09:00:00Z
// As Open Exchange Rates writes them: up to 6 decimals, a crypto rate in exponent form, a trailing-zero-free number.
export const RATES_TEXT: Record<string, string> = { BRL: "5.432109", EUR: "0.91", JPY: "157.3", BTC: "1.0234e-5", USD: "1" };

const error = (status: number, message: string, description: string) =>
  Response.json({ error: true, status, message, description }, { status });

export function startFakeOxr() {
  return startFakeHttp((req) => {
    if (req.method !== "GET" || req.path !== "/api/latest.json") return error(404, "not_found", "Client requested a non-existent resource/route.");
    const auth = req.headers.get("authorization") ?? (req.query.get("app_id") ? `Token ${req.query.get("app_id")}` : null);
    if (!auth) return error(401, "missing_app_id", "No App ID provided.");
    if (auth !== `Token ${FAKE_APP_ID}`) return error(401, "invalid_app_id", "Invalid App ID provided. Please sign up at https://openexchangerates.org/signup, or contact support@openexchangerates.org.");
    const base = req.query.get("base") ?? "USD";
    if (base !== "USD") return error(403, "not_allowed", "Changing the API `base` currency is available for Developer, Enterprise and Unlimited plan clients.");
    const wanted = req.query.get("symbols")?.split(",");
    const pairs = Object.entries(RATES_TEXT)
      .filter(([c]) => !wanted || wanted.includes(c))
      .map(([c, v]) => `    "${c}": ${v}`);
    const text = `{\n  "disclaimer": "Usage subject to terms: https://openexchangerates.org/terms",\n  "license": "https://openexchangerates.org/license",\n  "timestamp": ${FAKE_TIMESTAMP},\n  "base": "USD",\n  "rates": {\n${pairs.join(",\n")}\n  }\n}`;
    return new Response(text, { headers: { "content-type": "application/json; charset=utf-8" } });
  });
}

if (import.meta.main) {
  const fake = startFakeOxr();
  console.log(`fake Open Exchange Rates on ${fake.url}  (App ID: ${FAKE_APP_ID})`);
}
