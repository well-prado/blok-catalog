// The aws-kms nodes against the fake KMS JSON API, which recomputes each request's SigV4 signature: one test per
// behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { AUTH, FAKE_ACCESS_KEY, FAKE_SECRET_KEY, FAKE_SESSION, KEY_ARN, REGION, startFakeKms } from "../fake/server";
import encryptContract from "../nodes/v1/aws-kms/encrypt/encrypt.contract.json";
import encrypt from "../nodes/v1/aws-kms/encrypt/encrypt";
import decryptContract from "../nodes/v1/aws-kms/decrypt/decrypt.contract.json";
import decrypt from "../nodes/v1/aws-kms/decrypt/decrypt";

const fake = startFakeKms();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ kms: { accessKeyId: FAKE_ACCESS_KEY, secretAccessKey: FAKE_SECRET_KEY, region: REGION, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:kms", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const s of [FAKE_SECRET_KEY, FAKE_SESSION, "Signature="]) expect(String(e.message)).not.toContain(s);
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}
const plaintext = Buffer.from("a 32-byte data key, more or less").toString("base64");

describe("aws-kms/encrypt@1", () => {
  test("POST / with TrentService.Encrypt, the JSON 1.1 body and a SigV4 signature the fake recomputes", async () => {
    const out = await encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext, encryptionContext: { tenantId: "t_1" } }, ctx());
    fitsContract(out, encryptContract);
    expect(out).toMatchObject({ keyId: KEY_ARN, algorithm: "SYMMETRIC_DEFAULT" });
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/", body: { KeyId: "alias/app-data", Plaintext: plaintext, EncryptionContext: { tenantId: "t_1" } } });
    expect(r.headers.get("content-type")).toBe("application/x-amz-json-1.1");
    expect(r.headers.get("x-amz-target")).toBe("TrentService.Encrypt");
    expect(r.headers.get("x-amz-date")).toMatch(/^\d{8}T\d{6}Z$/);
    const auth = AUTH.exec(r.headers.get("authorization") ?? "");
    expect(auth).not.toBeNull();
    expect(auth![1]).toBe(FAKE_ACCESS_KEY);
    expect(auth![4]).toBe("content-type;host;x-amz-date;x-amz-target");
    expect(r.headers.get("x-amz-security-token")).toBeNull();
  });

  test("a session token travels in x-amz-security-token and is signed", async () => {
    await encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx({ connections: conn({ sessionToken: FAKE_SESSION }) }));
    const r = fake.requests[0]!;
    expect(r.headers.get("x-amz-security-token")).toBe(FAKE_SESSION);
    expect(r.headers.get("authorization")).toContain("x-amz-security-token");
  });

  test("a missing connection field or a bad region: a configuration error, nothing sent", async () => {
    for (const over of [{ accessKeyId: undefined }, { secretAccessKey: undefined }, { region: undefined }, { region: "https://evil" }]) {
      const e: any = await encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx({ connections: conn(over) })).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
    }
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("not base64, over 4 KB, a bad key id or algorithm: invalid_input, nothing sent", async () => {
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: "not base64!" }, ctx()), encryptContract)).code).toBe("invalid_input");
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: Buffer.alloc(4097).toString("base64") }, ctx()), encryptContract)).code).toBe("invalid_input");
      expect((await failure(encrypt({ keyId: "alias/app data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("invalid_input");
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext, algorithm: "AES" }, ctx()), encryptContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("a wrong secret key: unauthorized (InvalidSignatureException), without the key", async () => {
      const e = await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx({ connections: conn({ secretAccessKey: "wrong/secret/key/123" }) })), encryptContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).toContain("InvalidSignatureException");
      expect(e.message).not.toContain("wrong/secret/key/123");
    });
    test("an unknown access key or session token: unauthorized", async () => {
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx({ connections: conn({ accessKeyId: "AKIDOTHER" }) })), encryptContract)).code).toBe("unauthorized");
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx({ connections: conn({ sessionToken: "expired" }) })), encryptContract)).code).toBe("unauthorized");
    });
    test("an unknown alias: not_found", async () => {
      const e = await failure(encrypt({ keyId: "alias/nope", plaintextBase64: plaintext }, ctx()), encryptContract);
      expect(e).toMatchObject({ code: "not_found" });
      expect(e.message).toContain("NotFoundException");
    });
    test("a disabled key: provider_rejected", async () => {
      expect((await failure(encrypt({ keyId: "alias/disabled", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("provider_rejected");
    });
    test("AccessDeniedException: forbidden", async () => {
      fake.script({ path: "/", status: 400, body: { __type: "AccessDeniedException", message: "User is not authorized to perform: kms:Encrypt" } });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("forbidden");
    });
    test("ThrottlingException: rate_limited", async () => {
      fake.script({ path: "/", status: 400, body: { __type: "ThrottlingException", message: "Rate exceeded" } });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("rate_limited");
    });
    test("KMSInternalException, KeyUnavailableException, a 5xx, a dropped connection, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/", status: 500, body: { __type: "com.amazonaws.kms#KMSInternalException", message: "x" } });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/", status: 500, body: { __type: "KeyUnavailableException", message: "x" } });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/", status: 503 });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/", drop: true });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("upstream_unavailable");
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), encryptContract)).code).toBe("upstream_unavailable");
    });
    test("an unknown error type with a 400: invalid_input, by its status", async () => {
      fake.script({ path: "/", status: 400, body: { __type: "SomethingNewException", message: "x" } });
      expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("invalid_input");
    });
  });
});

describe("aws-kms/decrypt@1", () => {
  test("decrypts what encrypt made, with the same context (envelope encryption round trip)", async () => {
    const enc = await encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext, encryptionContext: { tenantId: "t_1" } }, ctx());
    fake.reset();
    const out = await decrypt({ ciphertextBase64: enc.ciphertextBase64, encryptionContext: { tenantId: "t_1" } }, ctx());
    fitsContract(out, decryptContract);
    expect(out).toEqual({ value: plaintext, keyId: KEY_ARN, algorithm: "SYMMETRIC_DEFAULT" });
    expect(fake.requests[0]!.headers.get("x-amz-target")).toBe("TrentService.Decrypt");
    expect(fake.requests[0]!.body).toEqual({ CiphertextBlob: enc.ciphertextBase64, EncryptionContext: { tenantId: "t_1" } });
  });

  describe("errors", () => {
    test("not base64: invalid_input, nothing sent", async () => {
      expect((await failure(decrypt({ ciphertextBase64: "%%%%" }, ctx()), decryptContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("another context or a mangled ciphertext: invalid_input (InvalidCiphertextException)", async () => {
      const enc = await encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext, encryptionContext: { tenantId: "t_1" } }, ctx());
      expect((await failure(decrypt({ ciphertextBase64: enc.ciphertextBase64, encryptionContext: { tenantId: "t_2" } }, ctx()), decryptContract)).code).toBe("invalid_input");
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("invalid_input");
    });
    test("a keyId that did not encrypt it: invalid_input (IncorrectKeyException)", async () => {
      const enc = await encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx());
      expect((await failure(decrypt({ ciphertextBase64: enc.ciphertextBase64, keyId: "alias/other" }, ctx()), decryptContract)).code).toBe("invalid_input");
    });
    test("a wrong secret key: unauthorized", async () => {
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx({ connections: conn({ secretAccessKey: "x" }) })), decryptContract)).code).toBe("unauthorized");
    });
    test("NotFoundException: not_found; AccessDeniedException: forbidden", async () => {
      fake.script({ path: "/", status: 400, body: { __type: "NotFoundException", message: "Key not found" } });
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("not_found");
      fake.script({ path: "/", status: 400, body: { __type: "AccessDeniedException", message: "no kms:Decrypt" } });
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("forbidden");
    });
    test("KMSInvalidStateException (key pending deletion): provider_rejected", async () => {
      fake.script({ path: "/", status: 400, body: { __type: "KMSInvalidStateException", message: "pending deletion" } });
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("provider_rejected");
    });
    test("ThrottlingException: rate_limited; a 5xx: upstream_unavailable", async () => {
      fake.script({ path: "/", status: 400, body: { __type: "ThrottlingException", message: "Rate exceeded" } });
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("rate_limited");
      fake.script({ path: "/", status: 500, body: { __type: "DependencyTimeoutException", message: "x" } });
      expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("upstream_unavailable");
    });
  });
});

test("no answer in time: timeout (both nodes)", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))) as unknown as typeof fetch;
  try {
    expect((await failure(encrypt({ keyId: "alias/app-data", plaintextBase64: plaintext }, ctx()), encryptContract)).code).toBe("timeout");
    expect((await failure(decrypt({ ciphertextBase64: "aGVsbG8=" }, ctx()), decryptContract)).code).toBe("timeout");
  } finally {
    globalThis.fetch = real;
  }
});
