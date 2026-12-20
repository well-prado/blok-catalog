// The azure-keyvault nodes against the fake Entra ID token endpoint and Key Vault: one test per behaviour their
// contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FAKE_TENANT, KEY_VERSION, SECRET_VERSIONS, startFakeKeyVault } from "../fake/server";
import { forgetTokens } from "../nodes/v1/azure-keyvault/lib/keyvault";
import secretContract from "../nodes/v1/azure-keyvault/get-secret/get-secret.contract.json";
import getSecret from "../nodes/v1/azure-keyvault/get-secret/get-secret";
import encryptContract from "../nodes/v1/azure-keyvault/encrypt/encrypt.contract.json";
import encrypt from "../nodes/v1/azure-keyvault/encrypt/encrypt";
import decryptContract from "../nodes/v1/azure-keyvault/decrypt/decrypt.contract.json";
import decrypt from "../nodes/v1/azure-keyvault/decrypt/decrypt";

const fake = startFakeKeyVault();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  forgetTokens();
});

const conn = (over: Record<string, unknown> = {}) => ({
  keyvault: { tenantId: FAKE_TENANT, clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, vaultUrl: fake.url, authBase: fake.url, ...over },
});
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:kv", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const s of [FAKE_CLIENT_SECRET, "fake-kv-access-token", "s3cr3t"]) expect(String(e.message)).not.toContain(s);
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("azure-keyvault/get-secret@1", () => {
  test("gets a token by client credentials, then reads the current version with it", async () => {
    const out = await getSecret({ name: "db-password" }, ctx());
    expect(out).toEqual({
      value: "s3cr3t-2",
      id: `https://fake.vault.azure.net/secrets/db-password/${SECRET_VERSIONS[1]}`,
      version: SECRET_VERSIONS[1]!,
      contentType: "text/plain",
      enabled: true,
      updated: "2025-12-20T12:00:00.000Z",
      expires: null,
    });
    fitsContract(out, secretContract);
    expect(fake.requests).toHaveLength(2);
    const [tok, get] = fake.requests;
    expect(tok).toMatchObject({ method: "POST", path: `/${FAKE_TENANT}/oauth2/v2.0/token` });
    expect(tok!.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(tok!.body))).toEqual({
      grant_type: "client_credentials",
      client_id: FAKE_CLIENT_ID,
      client_secret: FAKE_CLIENT_SECRET,
      scope: "https://vault.azure.net/.default",
    });
    expect(get).toMatchObject({ method: "GET", path: "/secrets/db-password" });
    expect(get!.query.get("api-version")).toBe("7.4");
    expect(get!.headers.get("authorization")).toBe("Bearer fake-kv-access-token-1");
  });

  test("a given version is read from its own path", async () => {
    expect((await getSecret({ name: "db-password", version: SECRET_VERSIONS[0] }, ctx())).value).toBe("s3cr3t-1");
    expect(fake.requests[1]!.path).toBe(`/secrets/db-password/${SECRET_VERSIONS[0]}`);
  });

  test("the token is reused until it expires", async () => {
    await getSecret({ name: "db-password" }, ctx());
    await getSecret({ name: "db-password" }, ctx());
    expect(fake.requestsTo("/*/oauth2/v2.0/token")).toHaveLength(1);
    expect(fake.issued()).toBeGreaterThanOrEqual(1);
  });

  test("a token the vault no longer takes is replaced once", async () => {
    await getSecret({ name: "db-password" }, ctx());
    fake.revoke();
    fake.reset();
    expect((await getSecret({ name: "db-password" }, ctx())).value).toBe("s3cr3t-2");
    expect(fake.requests.map((r) => r.path)).toEqual(["/secrets/db-password", `/${FAKE_TENANT}/oauth2/v2.0/token`, "/secrets/db-password"]);
  });

  test("a missing connection field: a configuration error, nothing sent", async () => {
    for (const f of ["tenantId", "clientId", "clientSecret", "vaultUrl"]) {
      const e: any = await getSecret({ name: "db-password" }, ctx({ connections: conn({ [f]: undefined }) })).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
    }
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("a bad name or version: invalid_input, nothing sent", async () => {
      expect((await failure(getSecret({ name: "db/password" }, ctx()), secretContract)).code).toBe("invalid_input");
      expect((await failure(getSecret({ name: "db-password", version: "../x" }, ctx()), secretContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("a wrong client secret: unauthorized, in Entra ID's words, without the secret", async () => {
      const e = await failure(getSecret({ name: "db-password" }, ctx({ connections: conn({ clientSecret: "wrong-secret-xyz" }) })), secretContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).toContain("invalid_client: AADSTS7000215");
      expect(e.message).not.toContain("wrong-secret-xyz");
      expect(e.message).not.toContain("Trace ID");
    });
    test("an unknown tenant or client: unauthorized", async () => {
      expect((await failure(getSecret({ name: "db-password" }, ctx({ connections: conn({ tenantId: "other-tenant" }) })), secretContract)).code).toBe("unauthorized");
      expect((await failure(getSecret({ name: "db-password" }, ctx({ connections: conn({ clientId: "other" }) })), secretContract)).code).toBe("unauthorized");
    });
    test("a vault that refuses every token: unauthorized after one fresh try", async () => {
      fake.script({ path: "/secrets/*", status: 401, times: 2, body: { error: { code: "Unauthorized", message: "AKV10032: Invalid issuer." } } });
      const e = await failure(getSecret({ name: "db-password" }, ctx()), secretContract);
      expect(e.code).toBe("unauthorized");
      expect(fake.requestsTo("/secrets/*")).toHaveLength(2);
    });
    test("an unknown secret: not_found", async () => {
      const e = await failure(getSecret({ name: "nope" }, ctx()), secretContract);
      expect(e.code).toBe("not_found");
      expect(e.message).toContain("SecretNotFound");
    });
    test("a disabled secret, or no access policy: forbidden", async () => {
      const e = await failure(getSecret({ name: "disabled-secret" }, ctx()), secretContract);
      expect(e.code).toBe("forbidden");
      expect(e.message).toContain("SecretDisabled");
    });
    test("an answer without a value: provider_rejected", async () => {
      fake.script({ path: "/secrets/*", body: { id: "x" } });
      expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("provider_rejected");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/secrets/*", status: 409, body: { error: { code: "Conflict", message: "x" } } });
      expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("provider_rejected");
    });
    test("429 from the vault or the token endpoint: rate_limited, with Retry-After", async () => {
      fake.script({ path: "/secrets/*", status: 429, body: { error: { code: "Throttled", message: "Request was not processed because too many requests were received." } } });
      const e = await failure(getSecret({ name: "db-password" }, ctx()), secretContract);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
      forgetTokens();
      fake.script({ path: "/*/oauth2/v2.0/token", status: 429, body: { error: "temporarily_unavailable" } });
      expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("rate_limited");
    });
    test("a 5xx, a dropped connection, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/secrets/*", status: 503 });
      expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("upstream_unavailable");
      forgetTokens();
      fake.script({ path: "/*/oauth2/v2.0/token", status: 500 });
      expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/secrets/*", drop: true, times: 2 });
      expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("upstream_unavailable");
      forgetTokens();
      expect((await failure(getSecret({ name: "db-password" }, ctx({ connections: conn({ authBase: "http://127.0.0.1:1" }) })), secretContract)).code).toBe("upstream_unavailable");
    });
  });
});

describe("azure-keyvault/encrypt@1 and decrypt@1", () => {
  const plaintext = Buffer.from("a 32-byte data key, more or less").toString("base64");

  test("encrypt sends RSA-OAEP-256 and base64url, and answers standard base64 with the key version", async () => {
    const out = await encrypt({ key: "data-key", plaintextBase64: plaintext }, ctx());
    fitsContract(out, encryptContract);
    expect(out).toMatchObject({ kid: `https://fake.vault.azure.net/keys/data-key/${KEY_VERSION}`, keyVersion: KEY_VERSION, algorithm: "RSA-OAEP-256" });
    expect(out.ciphertextBase64).toMatch(/^[A-Za-z0-9+/]+=*$/);
    const r = fake.requestsTo("/keys/*/encrypt")[0]!;
    expect(r.method).toBe("POST");
    expect(r.query.get("api-version")).toBe("7.4");
    expect(r.body).toEqual({ alg: "RSA-OAEP-256", value: Buffer.from(plaintext, "base64").toString("base64url") });
  });

  test("decrypt with the version encrypt answered gives the plaintext back (envelope encryption round trip)", async () => {
    const enc = await encrypt({ key: "data-key", algorithm: "RSA-OAEP", plaintextBase64: plaintext }, ctx());
    const out = await decrypt({ key: "data-key", version: enc.keyVersion!, algorithm: "RSA-OAEP", ciphertextBase64: enc.ciphertextBase64 }, ctx());
    fitsContract(out, decryptContract);
    expect(out).toEqual({ kid: enc.kid, keyVersion: KEY_VERSION, algorithm: "RSA-OAEP", value: plaintext });
    expect(fake.requestsTo("/keys/*/*/decrypt")[0]!.path).toBe(`/keys/data-key/${KEY_VERSION}/decrypt`);
  });

  describe("errors", () => {
    test("not base64, a bad key name or version: invalid_input, nothing sent", async () => {
      expect((await failure(encrypt({ key: "data-key", plaintextBase64: "not base64!" }, ctx()), encryptContract)).code).toBe("invalid_input");
      expect((await failure(encrypt({ key: "data-key", version: "v1.0", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("invalid_input");
      expect((await failure(decrypt({ key: "keys/x", ciphertextBase64: plaintext }, ctx()), decryptContract)).code).toBe("invalid_input");
      expect((await failure(decrypt({ key: "data-key", algorithm: "AES" as any, ciphertextBase64: plaintext }, ctx()), decryptContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("a ciphertext the key cannot decrypt: invalid_input", async () => {
      const enc = await encrypt({ key: "data-key", plaintextBase64: plaintext }, ctx());
      const e = await failure(decrypt({ key: "data-key", algorithm: "RSA1_5", ciphertextBase64: enc.ciphertextBase64 }, ctx()), decryptContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("BadParameter");
    });
    test("an unknown key or version: not_found", async () => {
      expect((await failure(encrypt({ key: "nope", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("not_found");
      expect((await failure(decrypt({ key: "data-key", version: "ffffffffffffffffffffffffffffffff", ciphertextBase64: plaintext }, ctx()), decryptContract)).code).toBe("not_found");
    });
    test("a key that may not encrypt: forbidden", async () => {
      const e = await failure(encrypt({ key: "sign-only", plaintextBase64: plaintext }, ctx()), encryptContract);
      expect(e.code).toBe("forbidden");
      expect(e.message).toContain("KeyOperationForbidden");
    });
    test("a wrong client secret: unauthorized", async () => {
      expect((await failure(decrypt({ key: "data-key", ciphertextBase64: plaintext }, ctx({ connections: conn({ clientSecret: "x" }) })), decryptContract)).code).toBe("unauthorized");
    });
    test("an answer without a value: provider_rejected", async () => {
      fake.script({ path: "/keys/*/encrypt", body: { kid: "x" } });
      expect((await failure(encrypt({ key: "data-key", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited; 5xx: upstream_unavailable", async () => {
      fake.script({ path: "/keys/*/encrypt", status: 429, body: { error: { code: "Throttled", message: "x" } } });
      expect((await failure(encrypt({ key: "data-key", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("rate_limited");
      fake.script({ path: "/keys/*/*/decrypt", status: 500 });
      expect((await failure(decrypt({ key: "data-key", version: KEY_VERSION, ciphertextBase64: plaintext }, ctx()), decryptContract)).code).toBe("upstream_unavailable");
    });
  });
});

test("no answer in time: timeout (every node)", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))) as unknown as typeof fetch;
  try {
    expect((await failure(getSecret({ name: "db-password" }, ctx()), secretContract)).code).toBe("timeout");
    expect((await failure(encrypt({ key: "data-key", plaintextBase64: "aGk=" }, ctx()), encryptContract)).code).toBe("timeout");
    expect((await failure(decrypt({ key: "data-key", ciphertextBase64: "aGk=" }, ctx()), decryptContract)).code).toBe("timeout");
  } finally {
    globalThis.fetch = real;
  }
});
