// The dropbox nodes against the fake Dropbox: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import uploadFile from "../nodes/v1/dropbox/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/dropbox/upload-file/upload-file.contract.json";
import downloadFile from "../nodes/v1/dropbox/download-file/download-file";
import downloadFileContract from "../nodes/v1/dropbox/download-file/download-file.contract.json";
import listFolder from "../nodes/v1/dropbox/list-folder/list-folder";
import listFolderContract from "../nodes/v1/dropbox/list-folder/list-folder.contract.json";
import deleteFile from "../nodes/v1/dropbox/delete-file/delete-file";
import deleteFileContract from "../nodes/v1/dropbox/delete-file/delete-file.contract.json";
import shareLink from "../nodes/v1/dropbox/share-link/share-link";
import shareLinkContract from "../nodes/v1/dropbox/share-link/share-link.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-dropbox-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { dropbox: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("dropbox/upload-file@1", () => {
  const input = { path: "/docs/ação.txt", contentBase64: "aGVsbG8=" };

  test("POST /2/files/upload: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ id: "id:a1", path: "/docs/ação.txt", size: 5, rev: "r1" } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/files/upload");
    expect(req.headers.get("dropbox-api-arg")).toBe("{\"path\":\"/docs/a\\u00e7\\u00e3o.txt\",\"mode\":\"overwrite\"}");
  });

  test("the bytes are the body", async () => {
    await uploadFile(input, ctx());
    expect(fake.requests[0]!.body).toBe("hello");
  });
});

describe("dropbox/download-file@1", () => {
  const input = { path: "/docs/a.txt" };

  test("POST /2/files/download: what it sends and what it answers", async () => {
    const out = await downloadFile(input as any, ctx());
    expect(out).toEqual({ name: "a.txt", size: 5, contentBase64: "aGVsbG8=" } as any);
    fits(out, downloadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/files/download");
    expect(req.headers.get("dropbox-api-arg")).toBe("{\"path\":\"/docs/a.txt\"}");
  });

  test("a path that is not there comes as 409: not_found", async () => {
    fake.script({ path: "/2/files/download", status: 409, body: { error_summary: "path/not_found/..", error: { ".tag": "path" } } });
    expect((await failure(downloadFile(input, ctx()), downloadFileContract, conn)).code).toBe("not_found");
  });
});

describe("dropbox/list-folder@1", () => {
  const input = { path: "/docs" };

  test("POST /2/files/list_folder: what it sends and what it answers", async () => {
    const out = await listFolder(input as any, ctx());
    expect(out).toEqual({ entries: [ { type: "file", id: "id:a1", name: "ação.txt", path: "/docs/ação.txt", size: 5, modifiedAt: "2026-12-01T00:00:00Z" } ], cursor: "c1", more: true } as any);
    fits(out, listFolderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/files/list_folder");
    expect(req.body).toEqual({ path: "/docs", recursive: false, limit: 500 });
  });

  test("the next page goes by cursor", async () => {
    expect(await listFolder({ cursor: "c1" }, ctx())).toEqual({ entries: [], cursor: "c2", more: false });
    expect(fake.requests[0]!.body).toEqual({ cursor: "c1" });
  });
});

describe("dropbox/delete-file@1", () => {
  const input = { path: "/docs/a.txt" };

  test("POST /2/files/delete_v2: what it sends and what it answers", async () => {
    const out = await deleteFile(input as any, ctx());
    expect(out).toEqual({ path: "/docs/ação.txt" } as any);
    fits(out, deleteFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/files/delete_v2");
    expect(req.body).toEqual({ path: "/docs/a.txt" });
  });
});

describe("dropbox/share-link@1", () => {
  const input = { path: "/docs/a.txt" };

  test("POST /2/sharing/create_shared_link_with_settings: what it sends and what it answers", async () => {
    const out = await shareLink(input as any, ctx());
    expect(out).toEqual({ url: "https://www.dropbox.com/s/a1" } as any);
    fits(out, shareLinkContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/sharing/create_shared_link_with_settings");
    expect(req.body).toEqual({ path: "/docs/a.txt", settings: { audience: "public" } });
  });

  test("already shared: the link it has", async () => {
    fake.script({ path: "/2/sharing/create_shared_link_with_settings", status: 409, body: { error_summary: "shared_link_already_exists/..", error: { ".tag": "shared_link_already_exists" } } });
    expect(await shareLink(input, ctx())).toEqual({ url: "https://www.dropbox.com/s/old" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [uploadFile, { path: "/docs/ação.txt", contentBase64: "aGVsbG8=" }, uploadFileContract, "/2/files/upload"],
  [downloadFile, { path: "/docs/a.txt" }, downloadFileContract, "/2/files/download"],
  [listFolder, { path: "/docs" }, listFolderContract, "/2/files/list_folder"],
  [deleteFile, { path: "/docs/a.txt" }, deleteFileContract, "/2/files/delete_v2"],
  [shareLink, { path: "/docs/a.txt" }, shareLinkContract, "/2/sharing/create_shared_link_with_settings"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test("a token without the permission, which comes as a 401: forbidden", async () => {
    fake.script({ path, status: 401, body: { error_summary: "missing_scope/", error: { ".tag": "missing_scope", required_scope: "files.content.write" } }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("forbidden");
  });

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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { dropbox: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
