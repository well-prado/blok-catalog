// The s3 nodes against the fake S3: the requests they send, and every failure mapped to a declared code.
// tests/minio.test.ts runs the same nodes against a real S3 implementation (signing, binary bodies, presigned URLs).
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_ACCESS_KEY, FAKE_BUCKET, FAKE_SECRET, SLOW_KEY, startFakeS3 } from "../fake/server";
import putContract from "../nodes/v1/s3/put-object/put-object.contract.json";
import getContract from "../nodes/v1/s3/get-object/get-object.contract.json";
import deleteContract from "../nodes/v1/s3/delete-object/delete-object.contract.json";
import presignContract from "../nodes/v1/s3/presign/presign.contract.json";
import putObject from "../nodes/v1/s3/put-object/put-object";
import getObject from "../nodes/v1/s3/get-object/get-object";
import deleteObject from "../nodes/v1/s3/delete-object/delete-object";
import presign from "../nodes/v1/s3/presign/presign";

const fake = startFakeS3();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({
  accessKeyId: FAKE_ACCESS_KEY,
  secretAccessKey: FAKE_SECRET,
  bucket: FAKE_BUCKET,
  region: "us-east-1",
  endpoint: fake.url,
  ...over,
});
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:store",
  attempt: 1,
  stepStarts: 1,
  connections: { s3: conn(over) },
});

// The thrown error, checked for a code its contract declares and for never carrying the secret.
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_SECRET);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

test("put-object writes text with its content type, signed with the access key", async () => {
  const out = await putObject({ key: "notes/a.txt", text: "hello", contentType: "text/markdown" }, ctx());
  expect(out).toEqual({ key: "notes/a.txt", size: 5 });
  fitsContract(out, putContract);
  expect(fake.requests).toHaveLength(1);
  const [req] = fake.requests;
  expect(req).toMatchObject({ method: "PUT", path: `/${FAKE_BUCKET}/notes/a.txt`, body: "hello" });
  expect(req!.headers.get("content-type")).toBe("text/markdown");
  expect(req!.headers.get("authorization")).toContain(`Credential=${FAKE_ACCESS_KEY}/`);
  expect(req!.headers.get("authorization")).not.toContain(FAKE_SECRET);
});

test("put-object writes base64 as its bytes", async () => {
  const out = await putObject({ key: "b.bin", base64: Buffer.from("raw bytes").toString("base64") }, ctx());
  expect(out).toEqual({ key: "b.bin", size: 9 });
  expect(fake.objects.get("b.bin")?.body).toBe("raw bytes");
});

test("put-object with neither text nor base64 sends nothing", async () => {
  const e: any = await putObject({ key: "x" }, ctx()).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined(); // a workflow bug, not a business error
  expect(fake.requests).toHaveLength(0);
});

test("get-object reads text, or base64", async () => {
  await putObject({ key: "a.txt", text: "olá" }, ctx());
  const asText = await getObject({ key: "a.txt" }, ctx());
  expect(asText).toEqual({ key: "a.txt", size: 4, text: "olá" });
  fitsContract(asText, getContract);
  expect(await getObject({ key: "a.txt", as: "base64" }, ctx())).toEqual({
    key: "a.txt",
    size: 4,
    base64: Buffer.from("olá").toString("base64"),
  });
});

test("get-object of a missing key: s3_not_found", async () => {
  const e = await failure(getObject({ key: "nope.txt" }, ctx()), getContract);
  expect(e.code).toBe("s3_not_found");
  expect(e.message).toContain("nope.txt");
});

test("delete-object deletes, and deleting again succeeds", async () => {
  await putObject({ key: "a.txt", text: "x" }, ctx());
  const out = await deleteObject({ key: "a.txt" }, ctx());
  expect(out).toEqual({ key: "a.txt" });
  fitsContract(out, deleteContract);
  expect(fake.objects.has("a.txt")).toBe(false);
  expect(await deleteObject({ key: "a.txt" }, ctx())).toEqual({ key: "a.txt" });
  expect(fake.requestsTo(`/${FAKE_BUCKET}/a.txt`, "DELETE")).toHaveLength(2);
});

test("presign signs a GET or PUT URL locally, with its expiry, and calls nothing", async () => {
  const before = Date.now();
  const out = await presign({ key: "a.txt", method: "PUT", expiresIn: 600 }, ctx());
  fitsContract(out, presignContract);
  expect(out.method).toBe("PUT");
  const url = new URL(out.url);
  expect(url.origin + url.pathname).toBe(`${fake.url}/${FAKE_BUCKET}/a.txt`);
  expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
  expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  expect(out.url).not.toContain(FAKE_SECRET);
  const expires = Date.parse(out.expiresAt);
  expect(expires).toBeGreaterThanOrEqual(before + 600_000 - 1000);
  expect(expires).toBeLessThanOrEqual(Date.now() + 600_000 + 1000);
  expect((await presign({ key: "a.txt" }, ctx())).method).toBe("GET"); // the contract's defaults
  expect(fake.requests).toHaveLength(0);
});

test("a connection without its secret: a configuration error, nothing sent", async () => {
  const e: any = await getObject({ key: "a" }, ctx({ secretAccessKey: undefined })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a wrong access key: s3_refused, in S3's words", async () => {
    const e = await failure(putObject({ key: "a", text: "x" }, ctx({ accessKeyId: "someone-else" })), putContract);
    expect(e.code).toBe("s3_refused");
    expect(e.message).toContain("InvalidAccessKeyId");
  });

  test("a bucket that is not there: s3_refused", async () => {
    const e = await failure(getObject({ key: "a" }, ctx({ bucket: "missing-bucket" })), getContract);
    expect(e).toMatchObject({ code: "s3_refused" });
    expect(e.message).toContain("NoSuchBucket");
  });

  test("503 SlowDown: s3_rate_limited, on every node that calls S3", async () => {
    expect((await failure(putObject({ key: SLOW_KEY, text: "x" }, ctx()), putContract)).code).toBe("s3_rate_limited");
    expect((await failure(getObject({ key: SLOW_KEY }, ctx()), getContract)).code).toBe("s3_rate_limited");
    expect((await failure(deleteObject({ key: SLOW_KEY }, ctx()), deleteContract)).code).toBe("s3_rate_limited");
  });

  test("a 5xx without an S3 error body: s3_unreachable", async () => {
    fake.script({ path: "/*/a.txt", status: 500 });
    expect((await failure(getObject({ key: "a.txt" }, ctx()), getContract)).code).toBe("s3_unreachable");
  });

  test("a dropped connection: s3_unreachable", async () => {
    // times 2: Bun's fetch resends once when a reused keep-alive connection drops.
    fake.script({ path: "/*/a.txt", drop: true, times: 2 });
    expect((await failure(putObject({ key: "a.txt", text: "x" }, ctx()), putContract)).code).toBe("s3_unreachable");
  });

  test("nothing listening: s3_unreachable", async () => {
    const e = await failure(deleteObject({ key: "a" }, ctx({ endpoint: "http://127.0.0.1:1" })), deleteContract);
    expect(e.code).toBe("s3_unreachable");
  });
});
