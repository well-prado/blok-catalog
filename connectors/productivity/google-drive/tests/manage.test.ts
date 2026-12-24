// The google-drive nodes against the fake Google Drive: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/manage";
import getFile from "../nodes/v1/google-drive/get-file/get-file";
import getFileContract from "../nodes/v1/google-drive/get-file/get-file.contract.json";
import createFolder from "../nodes/v1/google-drive/create-folder/create-folder";
import createFolderContract from "../nodes/v1/google-drive/create-folder/create-folder.contract.json";
import copyFile from "../nodes/v1/google-drive/copy-file/copy-file";
import copyFileContract from "../nodes/v1/google-drive/copy-file/copy-file.contract.json";
import updateFile from "../nodes/v1/google-drive/update-file/update-file";
import updateFileContract from "../nodes/v1/google-drive/update-file/update-file.contract.json";
import trashFile from "../nodes/v1/google-drive/trash-file/trash-file";
import trashFileContract from "../nodes/v1/google-drive/trash-file/trash-file.contract.json";
import shareFile from "../nodes/v1/google-drive/share-file/share-file";
import shareFileContract from "../nodes/v1/google-drive/share-file/share-file.contract.json";
import listChanges from "../nodes/v1/google-drive/list-changes/list-changes";
import listChangesContract from "../nodes/v1/google-drive/list-changes/list-changes.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-drive-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { drive: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-drive/get-file@1", () => {
  const input = { fileId: "f1" };

  test("GET /drive/v3/files/f1: what it sends and what it answers", async () => {
    const out = await getFile(input as any, ctx());
    expect(out).toEqual({ file: { id: "f1", name: "a.pdf", mimeType: "application/pdf", size: 3, modifiedTime: "2026-12-01T00:00:00Z", parents: [ "p1" ], url: "https://drive/f1", trashed: false } } as any);
    fits(out, getFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/drive/v3/files/f1");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,name,mimeType,size,modifiedTime,parents,webViewLink,trashed", supportsAllDrives: "true" });
  });
});

describe("google-drive/create-folder@1", () => {
  const input = { name: "Ana's", parentId: "p1" };

  test("POST /drive/v3/files: what it sends and what it answers", async () => {
    const out = await createFolder(input as any, ctx());
    expect(out).toEqual({ status: "created", folderId: "d1", url: "https://drive/d1" } as any);
    fits(out, createFolderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/drive/v3/files");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,webViewLink", supportsAllDrives: "true" });
    expect(req.body).toEqual({ name: "Ana's", mimeType: "application/vnd.google-apps.folder", parents: [ "p1" ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createFolder(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createFolderContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("reuse: the folder that is there, its name quoted", async () => {
    expect(await createFolder({ name: "Ana's", reuse: true }, ctx())).toEqual({ status: "found", folderId: "d0", url: "https://drive/d0" });
    expect(fake.requests[0]!.query.get("q")).toStartWith("name = 'Ana\\'s' and ");
  });
});

describe("google-drive/copy-file@1", () => {
  const input = { fileId: "f0", name: "a.pdf", parentId: "p1" };

  test("POST /drive/v3/files/f0/copy: what it sends and what it answers", async () => {
    const out = await copyFile(input as any, ctx());
    expect(out).toEqual({ status: "created", file: { id: "f1", name: "a.pdf", mimeType: "application/pdf", size: 3, modifiedTime: "2026-12-01T00:00:00Z", parents: [ "p1" ], url: "https://drive/f1", trashed: false } } as any);
    fits(out, copyFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/drive/v3/files/f0/copy");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,name,mimeType,size,modifiedTime,parents,webViewLink,trashed", supportsAllDrives: "true" });
    expect(req.body).toEqual({ name: "a.pdf", parents: [ "p1" ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await copyFile(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, copyFileContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("google-drive/update-file@1", () => {
  const input = { fileId: "f1", name: "b.pdf", folderId: "p2" };

  test("PATCH /drive/v3/files/f1: what it sends and what it answers", async () => {
    const out = await updateFile(input as any, ctx());
    expect(out).toEqual({ file: { id: "f1", name: "a.pdf", mimeType: "application/pdf", size: 3, modifiedTime: "2026-12-01T00:00:00Z", parents: [ "p1" ], url: "https://drive/f1", trashed: false } } as any);
    fits(out, updateFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/drive/v3/files/f1");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,name,mimeType,size,modifiedTime,parents,webViewLink,trashed", supportsAllDrives: "true", addParents: "p2", removeParents: "p1" });
    expect(req.body).toEqual({ name: "b.pdf" });
  });
});

describe("google-drive/trash-file@1", () => {
  const input = { fileId: "f2" };

  test("PATCH /drive/v3/files/f2: what it sends and what it answers", async () => {
    const out = await trashFile(input as any, ctx());
    expect(out).toEqual({ trashed: true } as any);
    fits(out, trashFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/drive/v3/files/f2");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "trashed", supportsAllDrives: "true" });
    expect(req.body).toEqual({ trashed: true });
  });
});

describe("google-drive/share-file@1", () => {
  const input = { fileId: "f1", role: "writer", with: "user", email: "ana@example.com" };

  test("POST /drive/v3/files/f1/permissions: what it sends and what it answers", async () => {
    const out = await shareFile(input as any, ctx());
    expect(out).toEqual({ permissionId: "perm1", url: "https://drive/f1" } as any);
    fits(out, shareFileContract.output);
    const req = fake.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/drive/v3/files/f1/permissions");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id", sendNotificationEmail: "false", supportsAllDrives: "true" });
    expect(req.body).toEqual({ type: "user", role: "writer", emailAddress: "ana@example.com" });
  });
});

describe("google-drive/list-changes@1", () => {
  const input = { cursor: "5" };

  test("GET /drive/v3/changes: what it sends and what it answers", async () => {
    const out = await listChanges(input as any, ctx());
    expect(out).toEqual({ files: [ { id: "f1", name: "a.pdf", mimeType: "application/pdf", size: 3, modifiedTime: "2026-12-01T00:00:00Z", parents: [ "p1" ], url: "https://drive/f1", trashed: false } ], removedIds: [ "f8" ], cursor: "9" } as any);
    fits(out, listChangesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/drive/v3/changes");
    expect(Object.fromEntries(req.query)).toEqual({ pageToken: "5", fields: "nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,size,modifiedTime,parents,webViewLink,trashed))", includeItemsFromAllDrives: "true", supportsAllDrives: "true" });
  });

  test("the first run: the position, no file; another folder's files are left out", async () => {
    expect(await listChanges({}, ctx())).toEqual({ files: [], removedIds: [], cursor: "5" });
    expect((await listChanges({ cursor: "5", folderId: "p9" }, ctx())).files).toEqual([]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getFile, { fileId: "f1" }, getFileContract, "/drive/v3/files/f1"],
  [createFolder, { name: "Ana's", parentId: "p1" }, createFolderContract, "/drive/v3/files"],
  [copyFile, { fileId: "f0", name: "a.pdf", parentId: "p1" }, copyFileContract, "/drive/v3/files/f0/copy"],
  [updateFile, { fileId: "f1", name: "b.pdf", folderId: "p2" }, updateFileContract, "/drive/v3/files/f1"],
  [trashFile, { fileId: "f2" }, trashFileContract, "/drive/v3/files/f2"],
  [shareFile, { fileId: "f1", role: "writer", with: "user", email: "ana@example.com" }, shareFileContract, "/drive/v3/files/f1/permissions"],
  [listChanges, { cursor: "5" }, listChangesContract, "/drive/v3/changes"],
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
    const e: any = await run(input, ctx({ connections: { drive: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
