// A fake GrowthBook SDK endpoint on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and client key: bind them as the growthbook connection's apiHost and
// clientKey)
// Answers follow GrowthBook's documented shape: GET /api/features/{clientKey} → {status: 200, features, dateUpdated}, or
// {status: 200, encryptedFeatures: "<iv base64>.<ciphertext base64>"} (AES-CBC) for an encrypted SDK connection; an
// unknown key → 400 {status: 400, error: "Invalid API key"}.
import { createCipheriv, randomBytes } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const CLIENT_KEY = "sdk-fake123";
export const ENCRYPTED_KEY = "sdk-encrypted";
export const DECRYPTION_KEY = Buffer.alloc(16, 7).toString("base64"); // 128-bit, as GrowthBook makes them

export const FEATURES: Record<string, unknown> = {
  "dark-mode": { defaultValue: false, rules: [{ id: "fr_br", condition: { country: { $in: ["BR", "PT"] } }, force: true }] },
  "new-checkout": {
    defaultValue: false,
    rules: [
      { id: "fr_staff", condition: { email: "ana@example.com" }, force: true },
      { id: "fr_rollout", force: true, coverage: 0.5, hashAttribute: "id", seed: "new-checkout", hashVersion: 2 },
    ],
  },
  "button-color": { defaultValue: "blue", rules: [{ id: "exp_1", key: "button-test", variations: ["blue", "green"], weights: [0.5, 0.5], hashVersion: 2 }] },
  "gated": { defaultValue: "base", rules: [{ id: "pre", parentConditions: [{ id: "dark-mode", condition: { value: true } }], force: "gated" }] },
};

export function encrypt(features: unknown, keyB64 = DECRYPTION_KEY): string {
  const iv = randomBytes(16);
  const c = createCipheriv("aes-128-cbc", Buffer.from(keyB64, "base64"), iv);
  const out = Buffer.concat([c.update(JSON.stringify(features), "utf8"), c.final()]);
  return `${iv.toString("base64")}.${out.toString("base64")}`;
}

export function startFakeGrowthbook() {
  const state = { features: FEATURES };
  const fake = startFakeHttp((req) => {
    const m = /^\/api\/features\/([^/]+)$/.exec(req.path);
    if (req.method !== "GET" || !m) return Response.json({ status: 404, error: "Not found" }, { status: 404 });
    if (m[1] === CLIENT_KEY) return Response.json({ status: 200, features: state.features, dateUpdated: "2026-12-01T00:00:00Z" });
    if (m[1] === ENCRYPTED_KEY) return Response.json({ status: 200, features: {}, encryptedFeatures: encrypt(state.features), dateUpdated: "2026-12-01T00:00:00Z" });
    return Response.json({ status: 400, error: "Invalid API key" }, { status: 400 });
  });
  return { ...fake, state };
}

if (import.meta.main) {
  const fake = startFakeGrowthbook();
  console.log(`fake GrowthBook on ${fake.url}  (clientKey ${CLIENT_KEY}; encrypted: ${ENCRYPTED_KEY} with decryptionKey ${DECRYPTION_KEY})`);
}
