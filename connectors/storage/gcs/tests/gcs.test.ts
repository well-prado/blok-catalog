// The gcs nodes against the fake Cloud Storage and token endpoint: one test per behaviour the contracts promise.
// The service account's RSA key is made here, for this run only: no private key is ever committed.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import {
  FAKE_ACCESS_TOKEN, FAKE_BUCKET, FAKE_EMAIL, LOCKED_BUCKET, MISSING_BUCKET, SLOW_KEY, startFakeGcs,
} from "../fake/server";
import putContract from "../nodes/v1/gcs/put/put.contract.json";
import getContract from "../nodes/v1/gcs/get/get.contract.json";
import deleteContract from "../nodes/v1/gcs/delete/delete.contract.json";
import presignContract from "../nodes/v1/gcs/presign/presign.contract.json";
import put from "../nodes/v1/gcs/put/put";
import get from "../nodes/v1/gcs/get/get";
import del from "../nodes/v1/gcs/delete/delete";
import presign from "../nodes/v1/gcs/presign/presign";
import { forgetTokens } from "../nodes/v1/gcs/lib/gcs";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const fake = startFakeGcs(publicKey);
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.objects.clear();
  forgetTokens();
});

const saJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "service_account", client_email: FAKE_EMAIL, private_key: PEM, token_uri: `${fake.url}/token`, ...over });
const conn = (over: Record<string, unknown> = {}) => ({ bucket: FAKE_BUCKET, serviceAccountJson: saJson(), apiBase: fake.url, ...over });
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:obj",
  attempt: 1,
  stepStarts: 1,
  connections: { gcs: conn(over) },
});
const tokenCtx = (over: Record<string, unknown> = {}) => ctx({ serviceAccountJson: undefined, accessToken: FAKE_ACCESS_TOKEN, ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain("PRIVATE KEY");
  expect(String(e.message)).not.toContain("ya29.");
  return e as Error & { code: string };
}

function fits(contract: { output: { properties: object; required: string[] } }, out: object) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("put, get, delete with a service account", () => {
  test("put trades a JWT for a token, uploads the media, and answers size, etag and generation", async () => {
    const out = await put({ key: "notes/olá mundo.txt", body: "hello gcs" }, ctx());
    expect(out).toMatchObject({ key: "notes/olá mundo.txt", size: 9 });
    expect(out.etag).toBeString();
    expect(out.generation).toMatch(/^\d+$/);
    fits(putContract, out);
    const [token, upload] = fake.requests;
    expect(token!.path).toBe("/token");
    expect(upload).toMatchObject({ method: "POST", path: `/upload/storage/v1/b/${FAKE_BUCKET}/o` });
    expect(upload!.query.get("uploadType")).toBe("media");
    expect(upload!.query.get("name")).toBe("notes/olá mundo.txt");
    expect(upload!.headers.get("authorization")).toBe("Bearer ya29.fake-1");
    expect(upload!.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(fake.objects.get(`${FAKE_BUCKET}/notes/olá mundo.txt`)?.body).toBe("hello gcs");
  });

  test("the token is kept: later steps trade no new JWT", async () => {
    await put({ key: "a", body: "1" }, ctx());
    await get({ key: "a" }, ctx());
    await del({ key: "a" }, ctx());
    expect(fake.tokenRequests()).toBe(1);
  });

  test("concurrent steps share one token exchange", async () => {
    await Promise.all(Array.from({ length: 8 }, (_, i) => put({ key: `c${i}`, body: "x" }, ctx())));
    expect(fake.tokenRequests()).toBe(1);
    expect(fake.objects.size).toBe(8);
  });

  test("a kept token Google refuses is traded again once", async () => {
    await put({ key: "a", body: "1" }, ctx());
    fake.revoke();
    expect(await get({ key: "a" }, ctx())).toMatchObject({ size: 1 });
    expect(fake.tokenRequests()).toBe(2);
  });

  test("put from contentBase64 keeps the given content type; get reads it back as base64", async () => {
    const b64 = Buffer.from("a,b\n1,2\n").toString("base64");
    await put({ key: "data/x.csv", contentBase64: b64, contentType: "text/csv" }, ctx());
    const out = await get({ key: "data/x.csv" }, ctx());
    expect(out).toMatchObject({ key: "data/x.csv", contentBase64: b64, contentType: "text/csv", size: 8 });
    fits(getContract, out);
    const r = fake.requests.at(-1)!;
    expect(r.path).toBe(`/storage/v1/b/${FAKE_BUCKET}/o/data%2Fx.csv`);
    expect(r.query.get("alt")).toBe("media");
  });

  test("delete removes the object; a second delete answers deleted: false", async () => {
    await put({ key: "x.txt", body: "x" }, ctx());
    const out = await del({ key: "x.txt" }, ctx());
    expect(out).toEqual({ key: "x.txt", deleted: true });
    fits(deleteContract, out);
    expect(await del({ key: "x.txt" }, ctx())).toEqual({ key: "x.txt", deleted: false });
  });

  test("an accessToken connection sends it and trades no JWT", async () => {
    await put({ key: "t.txt", body: "via token" }, tokenCtx());
    expect(fake.tokenRequests()).toBe(0);
    expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_ACCESS_TOKEN}`);
  });
});

describe("input", () => {
  test("put needs exactly one of contentBase64 or body, 5 MB at most, real base64", async () => {
    for (const input of [{ key: "a" }, { key: "a", body: "x", contentBase64: "eA==" }, { key: "a", contentBase64: "**" },
      { key: "a", contentBase64: Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64") }])
      expect((await failure(put(input, ctx()), putContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a key over 1024 bytes is invalid_input", async () => {
    expect((await failure(get({ key: "é".repeat(513) }, ctx()), getContract)).code).toBe("invalid_input");
  });
});

describe("errors", () => {
  test("a missing object: not_found, in Google's words", async () => {
    const e = await failure(get({ key: "nope.txt" }, ctx()), getContract);
    expect(e).toMatchObject({ code: "not_found", message: `Google Cloud Storage refused get nope.txt: No such object: ${FAKE_BUCKET}/nope.txt` });
  });

  test("a missing bucket: not_found on put and on delete", async () => {
    expect((await failure(put({ key: "a", body: "x" }, ctx({ bucket: MISSING_BUCKET })), putContract)).code).toBe("not_found");
    expect((await failure(del({ key: "a" }, ctx({ bucket: MISSING_BUCKET })), deleteContract)).code).toBe("not_found");
  });

  test("403: forbidden", async () => {
    expect((await failure(get({ key: "a" }, ctx({ bucket: LOCKED_BUCKET })), getContract)).code).toBe("forbidden");
  });

  test("a wrong accessToken (401): unauthorized", async () => {
    expect((await failure(get({ key: "a" }, tokenCtx({ accessToken: "ya29.wrong" })), getContract)).code).toBe("unauthorized");
  });

  test("a service account Google refuses (another key): unauthorized, the key never in the message", async () => {
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
    const e = await failure(put({ key: "a", body: "x" }, ctx({ serviceAccountJson: saJson({ private_key: other }) })), putContract);
    expect(e).toMatchObject({ code: "unauthorized", message: "Google refused the service account (invalid_grant: Invalid JWT Signature.)" });
    expect(fake.requestsTo(`/upload/storage/v1/b/*/o`)).toHaveLength(0);
  });

  test("a broken or missing credential: unauthorized, nothing sent", async () => {
    for (const over of [{ serviceAccountJson: "{not json" }, { serviceAccountJson: "{}" }, { serviceAccountJson: saJson({ private_key: "nope" }) },
      { serviceAccountJson: undefined }])
      expect((await failure(get({ key: "a" }, ctx(over)), getContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("tokenUri on the connection wins over the service account's token_uri", async () => {
    await put({ key: "a", body: "x" }, ctx({ serviceAccountJson: saJson({ token_uri: "http://127.0.0.1:9/token" }), tokenUri: `${fake.url}/token` }));
    expect(fake.tokenRequests()).toBe(1);
  });

  test("429 and a 429 at the token endpoint: rate_limited", async () => {
    fake.script({ path: `/storage/v1/b/${FAKE_BUCKET}/o/a`, status: 429, body: { error: { code: 429, message: "rateLimitExceeded" } } });
    expect((await failure(get({ key: "a" }, tokenCtx()), getContract)).code).toBe("rate_limited");
    fake.script({ path: "/token", status: 429, body: { error: "rate_limit_exceeded" } });
    expect((await failure(get({ key: "a" }, ctx()), getContract)).code).toBe("rate_limited");
  });

  test("a 503, and a 500 at the token endpoint: upstream_unavailable", async () => {
    fake.script({ path: `/storage/v1/b/${FAKE_BUCKET}/o/a`, status: 503 });
    expect((await failure(del({ key: "a" }, tokenCtx()), deleteContract)).code).toBe("upstream_unavailable");
    fake.script({ path: "/token", status: 500 });
    expect((await failure(del({ key: "a" }, ctx()), deleteContract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(get({ key: "a" }, tokenCtx({ apiBase: "http://127.0.0.1:9" })), getContract)).code).toBe("upstream_unavailable");
    const down = ctx({ serviceAccountJson: saJson({ token_uri: "http://127.0.0.1:9/token" }) });
    expect((await failure(get({ key: "a" }, down), getContract)).code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout", async () => {
    expect((await failure(put({ key: SLOW_KEY, body: "x" }, tokenCtx({ timeoutMs: 50 })), putContract)).code).toBe("timeout");
  });

  test("an object over 5 MB: gcs_too_large, without reading it", async () => {
    fake.script({ path: `/storage/v1/b/${FAKE_BUCKET}/o/big.bin`, status: 200, body: "x".repeat(5 * 1024 * 1024 + 1) });
    expect((await failure(get({ key: "big.bin" }, tokenCtx()), getContract)).code).toBe("gcs_too_large");
  });
});

describe("presign", () => {
  test("a V4 GET URL, signed with the service account's key, reads the object", async () => {
    await put({ key: "docs/a b!.txt", body: "shared" }, ctx());
    const before = Date.now();
    const out = await presign({ key: "docs/a b!.txt", expiresIn: 600 }, ctx());
    fits(presignContract, out);
    expect(out.method).toBe("GET");
    expect(Math.abs(Date.parse(out.expiresAt) - before - 600_000)).toBeLessThan(2000);
    const u = new URL(out.url);
    expect(u.pathname).toBe(`/${FAKE_BUCKET}/docs/a%20b%21.txt`);
    expect(u.searchParams.get("X-Goog-Algorithm")).toBe("GOOG4-RSA-SHA256");
    expect(u.searchParams.get("X-Goog-Credential")).toMatch(new RegExp(`^${FAKE_EMAIL}/\\d{8}/auto/storage/goog4_request$`));
    expect(u.searchParams.get("X-Goog-Expires")).toBe("600");
    expect(u.searchParams.get("X-Goog-SignedHeaders")).toBe("host");
    // The signature, checked here against Google's documented canonical request with the public key.
    const query = u.search.slice(1).split("&").filter((p) => !p.startsWith("X-Goog-Signature=")).join("&");
    const canonical = ["GET", u.pathname, query, `host:${u.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
    const date = u.searchParams.get("X-Goog-Date")!;
    const toSign = ["GOOG4-RSA-SHA256", date, `${date.slice(0, 8)}/auto/storage/goog4_request`,
      createHash("sha256").update(canonical).digest("hex")].join("\n");
    expect(verify("RSA-SHA256", Buffer.from(toSign), publicKey, Buffer.from(u.searchParams.get("X-Goog-Signature")!, "hex"))).toBe(true);
    const res = await fetch(out.url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("shared");
    expect(fake.tokenRequests()).toBe(1); // only put's: presign sends nothing
  });

  test("a PUT URL with a content type signs it and answers it to send", async () => {
    const out = await presign({ key: "up.txt", method: "PUT", contentType: "text/plain" }, ctx());
    expect(out.headers).toEqual({ "content-type": "text/plain" });
    expect(new URL(out.url).searchParams.get("X-Goog-SignedHeaders")).toBe("content-type;host");
    expect((await fetch(out.url, { method: "PUT", headers: out.headers, body: "uploaded" })).status).toBe(200);
    expect(fake.objects.get(`${FAKE_BUCKET}/up.txt`)?.body).toBe("uploaded");
    expect((await fetch(out.url, { method: "PUT", headers: { "content-type": "text/html" }, body: "x" })).status).toBe(403);
  });

  test("the real service's URL is on storage.googleapis.com", async () => {
    const out = await presign({ key: "a" }, ctx({ apiBase: undefined }));
    expect(out.url).toStartWith(`https://storage.googleapis.com/${FAKE_BUCKET}/a?X-Goog-Algorithm=GOOG4-RSA-SHA256&`);
  });

  test("an accessToken alone cannot sign: unauthorized", async () => {
    expect((await failure(presign({ key: "a" }, tokenCtx()), presignContract)).code).toBe("unauthorized");
  });

  test("expiresIn out of V4's range: invalid_input", async () => {
    expect((await failure(presign({ key: "a", expiresIn: 604801 }, ctx()), presignContract)).code).toBe("invalid_input");
    expect((await failure(presign({ key: "a", expiresIn: 0 }, ctx()), presignContract)).code).toBe("invalid_input");
  });
});
