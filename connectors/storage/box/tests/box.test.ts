// The box nodes against the fake Box: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import uploadFile from "../nodes/v1/box/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/box/upload-file/upload-file.contract.json";
import downloadFile from "../nodes/v1/box/download-file/download-file";
import downloadFileContract from "../nodes/v1/box/download-file/download-file.contract.json";
import listFolder from "../nodes/v1/box/list-folder/list-folder";
import listFolderContract from "../nodes/v1/box/list-folder/list-folder.contract.json";
import search from "../nodes/v1/box/search/search";
import searchContract from "../nodes/v1/box/search/search.contract.json";
import shareFile from "../nodes/v1/box/share-file/share-file";
import shareFileContract from "../nodes/v1/box/share-file/share-file.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-box-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { box: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("box/upload-file@1", () => {
  const input = { folderId: "0", name: "a.txt", contentBase64: "b2k=" };

  test("POST /api/2.0/files/content: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ file: { id: "f1", name: "a.txt", folder: false, bytes: 2, modifiedAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/2.0/files/content");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,type,name,size,modified_at" });
  });
});

describe("box/download-file@1", () => {
  const input = { id: "f1" };

  test("GET /2.0/files/f1/content: what it sends and what it answers", async () => {
    const out = await downloadFile(input as any, ctx());
    expect(out).toEqual({ contentBase64: "b2k=", bytes: 2 } as any);
    fits(out, downloadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2.0/files/f1/content");
  });

  test("over 5 MB: box_too_large", async () => {
    fake.script({ path: "/2.0/files/big/content", body: "x".repeat(5 * 1024 * 1024) });
    expect((await failure(downloadFile({ id: "big" }, ctx()), downloadFileContract, conn)).code).toBe("box_too_large");
  });
});

describe("box/list-folder@1", () => {
  const input = { folderId: "0" };

  test("GET /2.0/folders/0/items: what it sends and what it answers", async () => {
    const out = await listFolder(input as any, ctx());
    expect(out).toEqual({ items: [ { id: "d1", name: "Docs", folder: true, bytes: null, modifiedAt: null }, { id: "f1", name: "a.txt", folder: false, bytes: 2, modifiedAt: "2026-01-01T00:00:00Z" } ], next: "m2" } as any);
    fits(out, listFolderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2.0/folders/0/items");
    expect(Object.fromEntries(req.query)).toEqual({ usemarker: "true", limit: "100", fields: "id,type,name,size,modified_at" });
  });
});

describe("box/search@1", () => {
  const input = { query: "report", extensions: [ "pdf", "docx" ] };

  test("GET /2.0/search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ items: [ { id: "f1", name: "a.txt", folder: false, bytes: 2, modifiedAt: "2026-01-01T00:00:00Z" } ], total: 1 } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2.0/search");
    expect(Object.fromEntries(req.query)).toEqual({ query: "report", file_extensions: "pdf,docx", limit: "30", fields: "id,type,name,size,modified_at" });
  });
});

describe("box/share-file@1", () => {
  const input = { id: "f1", access: "company" };

  test("PUT /2.0/files/f1: what it sends and what it answers", async () => {
    const out = await shareFile(input as any, ctx());
    expect(out).toEqual({ url: "https://app.box.com/s/x", downloadUrl: "https://app.box.com/shared/static/x.txt" } as any);
    fits(out, shareFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/2.0/files/f1");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "shared_link" });
    expect(req.body).toEqual({ shared_link: { access: "company" } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [uploadFile, { folderId: "0", name: "a.txt", contentBase64: "b2k=" }, uploadFileContract, "/api/2.0/files/content"],
  [downloadFile, { id: "f1" }, downloadFileContract, "/2.0/files/f1/content"],
  [listFolder, { folderId: "0" }, listFolderContract, "/2.0/folders/0/items"],
  [search, { query: "report", extensions: [ "pdf", "docx" ] }, searchContract, "/2.0/search"],
  [shareFile, { id: "f1", access: "company" }, shareFileContract, "/2.0/files/f1"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { box: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
