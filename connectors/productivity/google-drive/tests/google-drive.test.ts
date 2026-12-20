// google-drive nodes against the fake Drive API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, FOLDER_ID, MODIFIED, NO_SCOPE_TOKEN, PNG, startFakeDrive } from "../fake/server";
import downloadContract from "../nodes/v1/google-drive/download-file/download-file.contract.json";
import downloadFile from "../nodes/v1/google-drive/download-file/download-file";
import listContract from "../nodes/v1/google-drive/list-files/list-files.contract.json";
import listFiles from "../nodes/v1/google-drive/list-files/list-files";
import uploadContract from "../nodes/v1/google-drive/upload-file/upload-file.contract.json";
import uploadFile from "../nodes/v1/google-drive/upload-file/upload-file";

const fake = startFakeDrive();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:drive",
  attempt: 1,
  stepStarts: 1,
  connections: { drive: { accessToken: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const withToken = (accessToken: string, apiBase = fake.url) => ctx({ connections: { drive: { accessToken, apiBase } } });

async function failure(p: Promise<unknown>, contract: { errors: string[] }, token = FAKE_TOKEN) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(token);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("list-files", () => {
  test("lists what the query matches, asking Drive for the fields it answers", async () => {
    const out = await listFiles({ query: `'${FOLDER_ID}' in parents and name contains 'o'` }, ctx());
    expect(out).toEqual({
      files: [
        { id: "file-notes", name: "notes.txt", mimeType: "text/plain", size: "10", modifiedTime: MODIFIED, parents: [FOLDER_ID] },
        { id: "file-logo", name: "logo.png", mimeType: "image/png", size: "10", modifiedTime: MODIFIED, parents: [FOLDER_ID] },
      ],
    });
    fitsContract(out, listContract);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "GET", path: "/drive/v3/files" });
    expect(r.query.get("q")).toBe(`'${FOLDER_ID}' in parents and name contains 'o'`);
    expect(r.query.get("fields")).toBe("nextPageToken,files(id,name,mimeType,size,modifiedTime,parents)");
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  test("pages: pageSize and the nextPageToken Drive gives, passed back as pageToken", async () => {
    const first = await listFiles({ pageSize: 3 }, ctx());
    expect(first.files.map((f) => f.id)).toEqual([FOLDER_ID, "file-notes", "file-logo"]);
    expect(first.nextPageToken).toBe("3");
    const second = await listFiles({ pageSize: 3, pageToken: first.nextPageToken }, ctx());
    expect(second).toEqual({ files: [{ id: "doc-plan", name: "Plan", mimeType: "application/vnd.google-apps.document", modifiedTime: MODIFIED, parents: [FOLDER_ID] }] });
    expect(fake.requests[1]!.query.get("pageToken")).toBe("3");
  });

  test("a query Drive cannot read: invalid_input", async () => {
    const e = await failure(listFiles({ query: "size > 3" }, ctx()), listContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Invalid Value" });
  });
});

describe("upload-file", () => {
  test("uploads text once as multipart/related, into the folder, and answers the new file", async () => {
    const out = await uploadFile({ name: "hi.txt", mimeType: "text/plain", content: "olá", parentId: FOLDER_ID }, ctx());
    expect(out).toEqual({ status: "uploaded", fileId: "file-new-1", name: "hi.txt", mimeType: "text/plain" });
    fitsContract(out, uploadContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/upload/drive/v3/files" });
    expect(r.query.get("uploadType")).toBe("multipart");
    expect(r.headers.get("content-type")).toMatch(/^multipart\/related; boundary=/);
    expect(fake.files().at(-1)).toMatchObject({ name: "hi.txt", mimeType: "text/plain", parents: [FOLDER_ID] });
    expect(new TextDecoder().decode(fake.files().at(-1)!.content)).toBe("olá");
  });

  test("base64 content goes up as its bytes, not as base64 text", async () => {
    const content = Buffer.from(PNG).toString("base64");
    await uploadFile({ name: "copy.png", mimeType: "image/png", content, encoding: "base64" }, ctx());
    // The kit reads the body as UTF-8, so compare what the exact bytes become through that same reading.
    expect(new TextDecoder().decode(fake.files().at(-1)!.content)).toBe(new TextDecoder().decode(PNG));
    expect(fake.files().at(-1)!.parents).toEqual([]);
  });

  test("a mimeType with a line break is refused before anything is sent", async () => {
    const e = await failure(uploadFile({ name: "x", mimeType: "text/plain\r\nX-Evil: 1", content: "x" }, ctx()), uploadContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a step that started before uploads nothing and answers maybe_uploaded", async () => {
    const out = await uploadFile({ name: "hi.txt", mimeType: "text/plain", content: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_uploaded", name: "hi.txt" });
    fitsContract(out, uploadContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run (stepStarts null) it uploads", async () => {
    const out = await uploadFile({ name: "hi.txt", mimeType: "text/plain", content: "hi" }, ctx({ stepStarts: null, stepKey: null }));
    expect(out.status).toBe("uploaded");
  });

  test("a folder that does not exist: not_found", async () => {
    const e = await failure(uploadFile({ name: "x", mimeType: "text/plain", content: "x", parentId: "nope" }, ctx()), uploadContract);
    expect(e).toMatchObject({ code: "not_found", message: "File not found: nope." });
  });

  test("a 5xx says the file may have been uploaded", async () => {
    fake.script({ path: "/upload/drive/v3/files", status: 503 });
    const e = await failure(uploadFile({ name: "x", mimeType: "text/plain", content: "x" }, ctx()), uploadContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been uploaded");
  });
});

describe("download-file", () => {
  test("downloads as text by default", async () => {
    const out = await downloadFile({ fileId: "file-notes" }, ctx());
    expect(out).toEqual({ fileId: "file-notes", mimeType: "text/plain", encoding: "text", content: "olá\nworld", size: 10 });
    fitsContract(out, downloadContract);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/drive/v3/files/file-notes" });
    expect(fake.requests[0]!.query.get("alt")).toBe("media");
  });

  test("base64 keeps every byte of a binary file", async () => {
    const out = await downloadFile({ fileId: "file-logo", encoding: "base64" }, ctx());
    expect(out).toMatchObject({ mimeType: "image/png", encoding: "base64", size: PNG.length });
    expect(new Uint8Array(Buffer.from(out.content, "base64"))).toEqual(PNG);
  });

  test("a Google Doc has no bytes to download: provider_rejected, in Drive's words", async () => {
    const e = await failure(downloadFile({ fileId: "doc-plan" }, ctx()), downloadContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("Use Export");
  });
});

// The failures every node maps the same way: the fake answers 401 and 403 by itself; a test scripts the rest.
const nodes = [
  { name: "list-files", contract: listContract, method: "GET", path: "/drive/v3/files", run: (c: any) => listFiles({}, c) },
  { name: "upload-file", contract: uploadContract, method: "POST", path: "/upload/drive/v3/files", run: (c: any) => uploadFile({ name: "x", mimeType: "text/plain", content: "x" }, c) },
  { name: "download-file", contract: downloadContract, method: "GET", path: "/drive/v3/files/*", run: (c: any) => downloadFile({ fileId: "file-notes" }, c) },
];

describe.each(nodes)("$name errors", ({ contract, method, path, run }) => {
  test("an expired token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(run(withToken("ya29.expired-token")), contract, "ya29.expired-token");
    expect(e.code).toBe("unauthorized");
  });

  test("a token without the scope: forbidden", async () => {
    const e = await failure(run(withToken(NO_SCOPE_TOKEN)), contract, NO_SCOPE_TOKEN);
    expect(e).toMatchObject({ code: "forbidden", message: "Request had insufficient authentication scopes." });
  });

  test("a 404: not_found", async () => {
    fake.script({ method, path, status: 404, body: { error: { code: 404, message: "File not found: x.", errors: [{ reason: "notFound" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("not_found");
  });

  test("429: rate_limited", async () => {
    fake.script({ method, path, status: 429, body: { error: { code: 429, message: "Rate Limit Exceeded", errors: [{ reason: "rateLimitExceeded" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("rate_limited");
  });

  test("403 userRateLimitExceeded is a rate limit too, not a refusal", async () => {
    fake.script({ method, path, status: 403, body: { error: { code: 403, message: "User Rate Limit Exceeded", errors: [{ domain: "usageLimits", reason: "userRateLimitExceeded" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ method, path, status: 500 });
    expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ method, path, drop: true, times: 2 });
    expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(run(withToken(FAKE_TOKEN, "http://127.0.0.1:1")), contract)).code).toBe("upstream_unavailable");
  });

  test("no accessToken in the connection: a configuration error, nothing sent", async () => {
    const e: any = await run(ctx({ connections: { drive: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

// Each refused HTTP status answers its common code (STANDARD.md); a full Drive is quota_exceeded on an upload.
const REFUSED = [[400, "invalid_input"], [403, "forbidden"], [409, "conflict"], [412, "conflict"], [410, "provider_rejected"]] as const;
for (const { name, contract, method, path, run } of nodes)
  test(`${name}: each refused status answers its common code`, async () => {
    for (const [status, code] of REFUSED) {
      fake.reset();
      fake.script({ method, path, status, body: { error: { code: status, message: `said ${status}`, errors: [{ reason: "x" }] } }, times: 2 });
      const e = await failure(run(ctx()), contract);
      expect([status, e.code, e.message]).toEqual([status, code, `said ${status}`]);
    }
  });

test("upload-file: a full Drive (403 storageQuotaExceeded) is quota_exceeded", async () => {
  const quota = { error: { code: 403, message: "The user's Drive storage quota has been exceeded.", errors: [{ reason: "storageQuotaExceeded" }] } };
  fake.script({ method: "POST", path: "/upload/drive/v3/files", status: 403, body: quota });
  const e = await failure(uploadFile({ name: "x", mimeType: "text/plain", content: "x" }, ctx()), uploadContract);
  expect(e).toMatchObject({ code: "quota_exceeded", message: "The user's Drive storage quota has been exceeded." });
});
