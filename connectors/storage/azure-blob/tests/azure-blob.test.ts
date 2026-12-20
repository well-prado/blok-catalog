// The azure-blob nodes against the fake Blob Storage: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
  FAKE_ACCOUNT, FAKE_CONTAINER, FAKE_KEY, FAKE_SAS, LOCKED_CONTAINER, MISSING_CONTAINER, SLOW_KEY, startFakeAzure,
} from "../fake/server";
import putContract from "../nodes/v1/azure-blob/put/put.contract.json";
import getContract from "../nodes/v1/azure-blob/get/get.contract.json";
import deleteContract from "../nodes/v1/azure-blob/delete/delete.contract.json";
import presignContract from "../nodes/v1/azure-blob/presign/presign.contract.json";
import put from "../nodes/v1/azure-blob/put/put";
import get from "../nodes/v1/azure-blob/get/get";
import del from "../nodes/v1/azure-blob/delete/delete";
import presign from "../nodes/v1/azure-blob/presign/presign";

const fake = startFakeAzure();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.blobs.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({
  accountName: FAKE_ACCOUNT,
  accountKey: FAKE_KEY,
  container: FAKE_CONTAINER,
  apiBase: fake.url,
  ...over,
});
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:blob",
  attempt: 1,
  stepStarts: 1,
  connections: { "azure-blob": conn(over) },
});

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  expect(String(e.message)).not.toContain("sig=");
  return e as Error & { code: string };
}

function fits(contract: { output: { properties: object; required: string[] } }, out: object) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("put, get, delete with Shared Key", () => {
  test("put uploads a block blob, signed, and answers size and etag", async () => {
    const out = await put({ key: "notes/olá mundo.txt", body: "hello azure" }, ctx());
    expect(out).toMatchObject({ key: "notes/olá mundo.txt", size: 11 });
    expect(out.etag).toStartWith('"0x8DC');
    fits(putContract, out);
    const r = fake.requests[0]!;
    expect(r.method).toBe("PUT");
    expect(r.path).toBe(`/${FAKE_CONTAINER}/notes/ol%C3%A1%20mundo.txt`);
    expect(r.headers.get("x-ms-blob-type")).toBe("BlockBlob");
    expect(r.headers.get("x-ms-version")).toBe("2022-11-02");
    expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(r.headers.get("authorization")).toStartWith(`SharedKey ${FAKE_ACCOUNT}:`);
    expect(fake.blobs.get(`${FAKE_CONTAINER}/notes/olá mundo.txt`)?.body).toBe("hello azure");
  });

  test("put from contentBase64 keeps the given content type; get reads it back as base64", async () => {
    const b64 = Buffer.from("a,b\n1,2\n").toString("base64");
    expect(await put({ key: "data.csv", contentBase64: b64, contentType: "text/csv" }, ctx())).toMatchObject({ size: 8 });
    const out = await get({ key: "data.csv" }, ctx());
    expect(out).toMatchObject({ key: "data.csv", contentBase64: b64, contentType: "text/csv", size: 8 });
    fits(getContract, out);
  });

  test("delete removes the blob; a second delete answers deleted: false", async () => {
    await put({ key: "x.txt", body: "x" }, ctx());
    const out = await del({ key: "x.txt" }, ctx());
    expect(out).toEqual({ key: "x.txt", deleted: true });
    fits(deleteContract, out);
    expect(fake.requests.at(-1)!.headers.get("x-ms-delete-snapshots")).toBe("include");
    expect(await del({ key: "x.txt" }, ctx())).toEqual({ key: "x.txt", deleted: false });
  });

  test("a sasToken connection sends the token and no Authorization header", async () => {
    const sas = { accountKey: undefined, sasToken: `?${FAKE_SAS}` };
    await put({ key: "s.txt", body: "via sas" }, ctx(sas));
    expect((await get({ key: "s.txt" }, ctx(sas))).contentBase64).toBe(Buffer.from("via sas").toString("base64"));
    const r = fake.requests[0]!;
    expect(r.headers.get("authorization")).toBeNull();
    expect(r.query.get("sig")).toBe(new URLSearchParams(FAKE_SAS).get("sig"));
  });
});

describe("input", () => {
  test("put needs exactly one of contentBase64 or body", async () => {
    expect((await failure(put({ key: "a" }, ctx()), putContract)).code).toBe("invalid_input");
    expect((await failure(put({ key: "a", body: "x", contentBase64: "eA==" }, ctx()), putContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("put refuses more than 5 MB and bad base64 before any request", async () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64");
    expect((await failure(put({ key: "a", contentBase64: big }, ctx()), putContract)).code).toBe("invalid_input");
    expect((await failure(put({ key: "a", contentBase64: "not base64!" }, ctx()), putContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an empty key is invalid_input", async () => {
    expect((await failure(get({ key: "" }, ctx()), getContract)).code).toBe("invalid_input");
  });
});

describe("errors", () => {
  test("a missing blob: not_found, in Azure's words", async () => {
    const e = await failure(get({ key: "nope.txt" }, ctx()), getContract);
    expect(e).toMatchObject({ code: "not_found", message: "Azure refused get nope.txt (BlobNotFound): The specified blob does not exist." });
  });

  test("a missing container: not_found on put and on delete", async () => {
    expect((await failure(put({ key: "a", body: "x" }, ctx({ container: MISSING_CONTAINER })), putContract)).code).toBe("not_found");
    expect((await failure(del({ key: "a" }, ctx({ container: MISSING_CONTAINER })), deleteContract)).code).toBe("not_found");
  });

  test("a wrong account key (403 AuthenticationFailed): unauthorized", async () => {
    const wrong = Buffer.from("another key entirely").toString("base64");
    const e = await failure(put({ key: "a", body: "x" }, ctx({ accountKey: wrong })), putContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain(wrong);
  });

  test("403 AuthorizationFailure: forbidden", async () => {
    expect((await failure(get({ key: "a" }, ctx({ container: LOCKED_CONTAINER })), getContract)).code).toBe("forbidden");
  });

  test("a 401: unauthorized", async () => {
    fake.script({ path: `/${FAKE_CONTAINER}/a`, status: 401 });
    expect((await failure(get({ key: "a" }, ctx()), getContract)).code).toBe("unauthorized");
  });

  test("no accountKey nor sasToken: unauthorized, nothing sent", async () => {
    expect((await failure(get({ key: "a" }, ctx({ accountKey: undefined })), getContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("503 ServerBusy and 429: rate_limited", async () => {
    fake.script({ path: `/${FAKE_CONTAINER}/a`, status: 429 });
    expect((await failure(put({ key: "a", body: "x" }, ctx()), putContract)).code).toBe("rate_limited");
    const busy = startFakeAzureBusy();
    try {
      expect((await failure(get({ key: "a" }, ctx({ apiBase: busy.url })), getContract)).code).toBe("rate_limited");
    } finally {
      busy.stop();
    }
  });

  test("a 500: upstream_unavailable", async () => {
    fake.script({ path: `/${FAKE_CONTAINER}/a`, status: 500 });
    expect((await failure(del({ key: "a" }, ctx()), deleteContract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection or nothing listening: upstream_unavailable", async () => {
    // A fresh fake: on a reused keep-alive socket Bun's fetch resends a request whose connection broke.
    const fresh = startFakeAzure();
    try {
      fresh.script({ method: "PUT", path: `/${FAKE_CONTAINER}/a`, drop: true, times: 2 });
      expect((await failure(put({ key: "a", body: "x" }, ctx({ apiBase: fresh.url })), putContract)).code).toBe("upstream_unavailable");
    } finally {
      fresh.stop();
    }
    expect((await failure(get({ key: "a" }, ctx({ apiBase: "http://127.0.0.1:9" })), getContract)).code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout", async () => {
    expect((await failure(put({ key: SLOW_KEY, body: "x" }, ctx({ timeoutMs: 50 })), putContract)).code).toBe("timeout");
  });

  test("a blob over 5 MB: azure_blob_too_large, without reading it", async () => {
    fake.script({ path: `/${FAKE_CONTAINER}/big.bin`, status: 200, body: "x".repeat(5 * 1024 * 1024 + 1) });
    expect((await failure(get({ key: "big.bin" }, ctx()), getContract)).code).toBe("azure_blob_too_large");
  });
});

// A second fake whose every answer is Azure's throttling one.
function startFakeAzureBusy() {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () =>
      new Response("<Error><Code>ServerBusy</Code><Message>The server is busy.</Message></Error>", {
        status: 503,
        headers: { "content-type": "application/xml" },
      }),
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

describe("presign", () => {
  test("a GET URL signed with the account key reads the blob, and only until it expires", async () => {
    await put({ key: "docs/a b.txt", body: "shared" }, ctx());
    const out = await presign({ key: "docs/a b.txt", expiresIn: 600 }, ctx());
    fits(presignContract, out);
    expect(out.method).toBe("GET");
    expect(Math.abs(Date.parse(out.expiresAt) - Date.now() - 600_000)).toBeLessThan(2000);
    const u = new URL(out.url);
    expect(u.pathname).toBe(`/${FAKE_CONTAINER}/docs/a%20b.txt`);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ sv: "2022-11-02", sr: "b", sp: "r", spr: "https,http" });
    // The signature, recomputed here from Azure's documented string-to-sign.
    const fields = ["r", "", u.searchParams.get("se"), `/blob/${FAKE_ACCOUNT}/${FAKE_CONTAINER}/docs/a b.txt`, "", "", "https,http",
      "2022-11-02", "b", "", "", "", "", "", "", ""];
    const sig = createHmac("sha256", Buffer.from(FAKE_KEY, "base64")).update(fields.join("\n")).digest("base64");
    expect(u.searchParams.get("sig")).toBe(sig);
    const res = await fetch(out.url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("shared");
  });

  test("a PUT URL takes an upload with the headers it answers", async () => {
    const out = await presign({ key: "up.txt", method: "PUT", contentType: "text/plain" }, ctx());
    expect(out.headers).toEqual({ "x-ms-blob-type": "BlockBlob", "content-type": "text/plain" });
    expect(new URL(out.url).searchParams.get("sp")).toBe("cw");
    const res = await fetch(out.url, { method: "PUT", headers: out.headers, body: "uploaded" });
    expect(res.status).toBe(201);
    expect(fake.blobs.get(`${FAKE_CONTAINER}/up.txt`)?.body).toBe("uploaded");
  });

  test("a GET URL does not write", async () => {
    const out = await presign({ key: "up.txt" }, ctx());
    expect((await fetch(out.url, { method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, body: "no" })).status).toBe(403);
  });

  test("the real service's URL is https-only", async () => {
    const out = await presign({ key: "a" }, ctx({ apiBase: undefined }));
    expect(out.url).toStartWith(`https://${FAKE_ACCOUNT}.blob.core.windows.net/${FAKE_CONTAINER}/a?`);
    expect(new URL(out.url).searchParams.get("spr")).toBe("https");
  });

  test("a sasToken connection answers the URL with its token, expiring with it", async () => {
    const out = await presign({ key: "a" }, ctx({ accountKey: undefined, sasToken: FAKE_SAS }));
    expect(out).toEqual({ url: `${fake.url}/${FAKE_CONTAINER}/a?${FAKE_SAS}`, method: "GET", expiresAt: "2030-01-01T00:00:00.000Z" });
  });

  test("expiresIn out of range: invalid_input", async () => {
    expect((await failure(presign({ key: "a", expiresIn: 0 }, ctx()), presignContract)).code).toBe("invalid_input");
    expect((await failure(presign({ key: "a", expiresIn: 604801 }, ctx()), presignContract)).code).toBe("invalid_input");
  });
});
