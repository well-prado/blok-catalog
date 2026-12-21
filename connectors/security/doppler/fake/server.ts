// A fake Doppler API (one project config) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the doppler connection's apiBase and token)
// Answers follow Doppler's documented shapes, `Authorization: Bearer <token>`: GET /v3/configs/config/secret?name= →
// {name, value: {raw, computed, note}, success: true}; GET /v3/configs/config/secrets/download?format=json → {NAME:
// value, ..., DOPPLER_PROJECT, DOPPLER_CONFIG, DOPPLER_ENVIRONMENT}; errors {messages: [...], success: false}. A
// ${REF} in a raw value is computed from the other secrets, as Doppler does.
import { startFakeHttp } from "../../../../kit/fake-http";

export const TOKEN = "fake-doppler-tok";

export const RAW: Record<string, string> = {
  API_HOST: "api.example.com",
  API_URL: "https://${API_HOST}/v1",
  STRIPE_KEY: "sk_test_fake_123",
  TENANT_42_API_KEY: "tenant42-key-abcd",
};

const err = (status: number, ...messages: string[]) => Response.json({ messages, success: false }, { status });
const computed = (raw: string) => raw.replace(/\$\{([A-Z0-9_]+)\}/g, (_, k) => RAW[k] ?? "");

export function startFakeDoppler() {
  return startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${TOKEN}`) return err(401, "Invalid Auth token");
    const project = req.query.get("project");
    const config = req.query.get("config");
    if ((project && project !== "backend") || (config && config !== "prd")) return err(404, "Could not find requested config");
    if (req.method === "GET" && req.path === "/v3/configs/config/secret") {
      const name = req.query.get("name") ?? "";
      if (!(name in RAW)) return err(404, "Could not find requested secret");
      return Response.json({ name, value: { raw: RAW[name], computed: computed(RAW[name]!), note: "" }, success: true });
    }
    if (req.method === "GET" && req.path === "/v3/configs/config/secrets/download") {
      if (req.query.get("format") !== "json") return err(400, "Invalid format");
      return Response.json({
        ...Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, computed(v)])),
        DOPPLER_CONFIG: "prd",
        DOPPLER_ENVIRONMENT: "prd",
        DOPPLER_PROJECT: "backend",
      });
    }
    return err(404, "Not found");
  });
}

if (import.meta.main) {
  const fake = startFakeDoppler();
  console.log(`fake Doppler on ${fake.url}  (token ${TOKEN})`);
}
