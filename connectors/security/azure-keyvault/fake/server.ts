// A fake Microsoft Entra ID token endpoint and Azure Key Vault data plane (secrets get, keys encrypt/decrypt), on the
// shared fake-http kit, for this connector's tests. One server plays both: bind its URL as authBase and vaultUrl.
// Run alone: bun fake/server.ts   (prints its URL and the credentials it accepts)
// Answers follow the documented shapes: {token_type, expires_in, access_token} or {error, error_description};
// {value, id, attributes}; {kid, value}; vault errors {error: {code, message, innererror?}}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TENANT = "11111111-2222-3333-4444-555555555555";
export const FAKE_CLIENT_ID = "fake-client-id";
export const FAKE_CLIENT_SECRET = "fake-client-secret-value";
export const SECRET_VERSIONS = ["0a1b2c3d4e5f60718293a4b5c6d7e8f9", "f9e8d7c6b5a4938271605f4e3d2c1b0a"]; // oldest first
export const KEY_VERSION = "1234567890abcdef1234567890abcdef";
export const UPDATED = 1_766_232_000; // 2025-12-20T12:00:00Z

const aad = (status: number, error: string, description: string) =>
  Response.json({ error, error_description: `${description}\r\nTrace ID: 0000\r\nCorrelation ID: 0000`, error_codes: [0] }, { status });
const kv = (status: number, code: string, message: string, inner?: string) =>
  Response.json({ error: { code, message, ...(inner ? { innererror: { code: inner } } : {}) } }, { status });
const url = (s: string) => Buffer.from(s).toString("base64url");

export function startFakeKeyVault() {
  const live = new Set<string>();
  let issued = 0;
  const fake = startFakeHttp((req) => {
    const t = /^\/([^/]+)\/oauth2\/v2\.0\/token$/.exec(req.path);
    if (req.method === "POST" && t) {
      const f = new URLSearchParams(typeof req.body === "string" ? req.body : "");
      if (t[1] !== FAKE_TENANT) return aad(400, "invalid_request", `AADSTS90002: Tenant '${t[1]}' not found.`);
      if (f.get("grant_type") !== "client_credentials" || f.get("scope") !== "https://vault.azure.net/.default")
        return aad(400, "invalid_request", "AADSTS900144: The request body must contain the following parameter: 'grant_type'.");
      if (f.get("client_id") !== FAKE_CLIENT_ID) return aad(400, "unauthorized_client", `AADSTS700016: Application with identifier '${f.get("client_id")}' was not found.`);
      if (f.get("client_secret") !== FAKE_CLIENT_SECRET) return aad(401, "invalid_client", "AADSTS7000215: Invalid client secret provided.");
      const token = `fake-kv-access-token-${++issued}`;
      live.add(token);
      return Response.json({ token_type: "Bearer", expires_in: 3599, ext_expires_in: 3599, access_token: token });
    }
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ") || !live.has(auth.slice(7))) return kv(401, "Unauthorized", "AKV10000: Request is missing a Bearer or PoP token.");
    if (req.query.get("api-version") !== "7.4") return kv(400, "BadParameter", "The specified version is not supported.");
    const base = `https://fake.vault.azure.net`;

    const s = /^\/secrets\/([^/]+)(?:\/([^/]+))?$/.exec(req.path);
    if (req.method === "GET" && s) {
      if (s[1] === "disabled-secret") return kv(403, "Forbidden", "Operation get is not allowed on a disabled secret.", "SecretDisabled");
      const version = s[2] ?? SECRET_VERSIONS.at(-1)!;
      if (s[1] !== "db-password" || !SECRET_VERSIONS.includes(version))
        return kv(404, "SecretNotFound", `A secret with (name/id) ${s[1]}/${s[2] ?? ""} was not found in this key vault.`);
      return Response.json({
        value: `s3cr3t-${SECRET_VERSIONS.indexOf(version) + 1}`,
        id: `${base}/secrets/db-password/${version}`,
        contentType: "text/plain",
        attributes: { enabled: true, created: UPDATED, updated: UPDATED, recoveryLevel: "Recoverable+Purgeable" },
        tags: {},
      });
    }
    const k = /^\/keys\/([^/]+)(?:\/([^/]+))?\/(encrypt|decrypt)$/.exec(req.path);
    if (req.method === "POST" && k) {
      const [, name, v, op] = k;
      if (name === "sign-only") return kv(403, "Forbidden", `Operation ${op} is not permitted on this key.`, "KeyOperationForbidden");
      if (name !== "data-key" || (v && v !== KEY_VERSION)) return kv(404, "KeyNotFound", `A key with (name/id) ${name} was not found in this key vault.`);
      const { alg, value } = req.body ?? {};
      if (!["RSA-OAEP-256", "RSA-OAEP", "RSA1_5"].includes(alg) || typeof value !== "string" || /[+/=]/.test(value))
        return kv(400, "BadParameter", "Property alg or value is invalid.");
      const kid = `${base}/keys/data-key/${KEY_VERSION}`;
      if (op === "encrypt") return Response.json({ kid, value: url(`kv:${alg}:${value}`) });
      const plain = Buffer.from(value, "base64url").toString();
      const m = /^kv:([^:]+):(.*)$/.exec(plain);
      if (!m || m[1] !== alg) return kv(400, "BadParameter", "Error while decrypting.");
      return Response.json({ kid, value: m[2] });
    }
    return kv(404, "NotFound", "Not found.");
  });
  return { ...fake, live, revoke: () => live.clear(), issued: () => issued };
}

if (import.meta.main) {
  const fake = startFakeKeyVault();
  console.log(`fake Entra ID + Key Vault on ${fake.url}  (tenantId ${FAKE_TENANT}, clientId ${FAKE_CLIENT_ID}, clientSecret ${FAKE_CLIENT_SECRET})`);
}
