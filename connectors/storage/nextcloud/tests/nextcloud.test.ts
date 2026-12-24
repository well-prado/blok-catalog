// The nextcloud nodes against the fake Nextcloud: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import uploadFile from "../nodes/v1/nextcloud/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/nextcloud/upload-file/upload-file.contract.json";
import downloadFile from "../nodes/v1/nextcloud/download-file/download-file";
import downloadFileContract from "../nodes/v1/nextcloud/download-file/download-file.contract.json";
import listFolder from "../nodes/v1/nextcloud/list-folder/list-folder";
import listFolderContract from "../nodes/v1/nextcloud/list-folder/list-folder.contract.json";
import createFolder from "../nodes/v1/nextcloud/create-folder/create-folder";
import createFolderContract from "../nodes/v1/nextcloud/create-folder/create-folder.contract.json";
import deleteFile from "../nodes/v1/nextcloud/delete-file/delete-file";
import deleteFileContract from "../nodes/v1/nextcloud/delete-file/delete-file.contract.json";
import share from "../nodes/v1/nextcloud/share/share";
import shareContract from "../nodes/v1/nextcloud/share/share.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { username: "fake-nextcloud-username", password: "fake-nextcloud-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { nextcloud: { ...conn, url: fake.url } },
  ...over,
});

describe("nextcloud/upload-file@1", () => {
  const input = { path: "Reports/may 1.txt", text: "olá", contentType: "text/plain" };

  test("PUT /remote.php/dav/files/fake-nextcloud-username/Reports/may%201.txt: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ path: "Reports/may 1.txt", bytes: 4, etag: "\"e1\"" } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/remote.php/dav/files/fake-nextcloud-username/Reports/may%201.txt");
    expect(req.headers.get("content-type")).toBe("text/plain");
  });
});

describe("nextcloud/download-file@1", () => {
  const input = { path: "a.txt" };

  test("GET /remote.php/dav/files/fake-nextcloud-username/a.txt: what it sends and what it answers", async () => {
    const out = await downloadFile(input as any, ctx());
    expect(out).toEqual({ contentBase64: "b2k=", contentType: "text/plain", bytes: 2 } as any);
    fits(out, downloadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/remote.php/dav/files/fake-nextcloud-username/a.txt");
  });

  test("over 5 MB: nextcloud_too_large", async () => {
    fake.script({ path: "/remote.php/dav/files/*/big.bin", body: "x".repeat(5 * 1024 * 1024) });
    expect((await failure(downloadFile({ path: "big.bin" }, ctx()), downloadFileContract, conn)).code).toBe("nextcloud_too_large");
  });
});

describe("nextcloud/list-folder@1", () => {
  const input = { path: "Reports" };

  test("PROPFIND /remote.php/dav/files/fake-nextcloud-username/Reports: what it sends and what it answers", async () => {
    const out = await listFolder(input as any, ctx());
    expect(out).toEqual({ items: [ { name: "a & b.txt", path: "Reports/a & b.txt", folder: false, bytes: 4, contentType: "text/plain", modifiedAt: "2026-01-01T00:00:00.000Z" }, { name: "2026", path: "Reports/2026", folder: true, bytes: null, contentType: null, modifiedAt: null } ] } as any);
    fits(out, listFolderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PROPFIND");
    expect(req.path).toBe("/remote.php/dav/files/fake-nextcloud-username/Reports");
    expect(req.headers.get("depth")).toBe("1");
  });
});

describe("nextcloud/create-folder@1", () => {
  const input = { path: "Reports" };

  test("MKCOL /remote.php/dav/files/fake-nextcloud-username/Reports: what it sends and what it answers", async () => {
    const out = await createFolder(input as any, ctx());
    expect(out).toEqual({ path: "Reports" } as any);
    fits(out, createFolderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("MKCOL");
    expect(req.path).toBe("/remote.php/dav/files/fake-nextcloud-username/Reports");
  });

  test("a folder that exists: conflict", async () => {
    fake.script({ path: "/remote.php/dav/files/*/Reports", status: 405, body: { message: "exists" } });
    expect((await failure(createFolder(input, ctx()), createFolderContract, conn)).code).toBe("conflict");
  });
});

describe("nextcloud/delete-file@1", () => {
  const input = { path: "old.txt" };

  test("DELETE /remote.php/dav/files/fake-nextcloud-username/old.txt: what it sends and what it answers", async () => {
    const out = await deleteFile(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/remote.php/dav/files/fake-nextcloud-username/old.txt");
  });
});

describe("nextcloud/share@1", () => {
  const input = { path: "Reports", expiresOn: "2027-01-31" };

  test("POST /ocs/v2.php/apps/files_sharing/api/v1/shares: what it sends and what it answers", async () => {
    const out = await share(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "7", url: "https://cloud.example.com/s/abc" } as any);
    fits(out, shareContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/ocs/v2.php/apps/files_sharing/api/v1/shares");
    expect(Object.fromEntries(req.query)).toEqual({ format: "json" });
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ path: "Reports", shareType: "3", permissions: "1", expireDate: "2027-01-31" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await share(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, shareContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [uploadFile, { path: "Reports/may 1.txt", text: "olá", contentType: "text/plain" }, uploadFileContract, "/remote.php/dav/files/fake-nextcloud-username/Reports/may%201.txt"],
  [downloadFile, { path: "a.txt" }, downloadFileContract, "/remote.php/dav/files/fake-nextcloud-username/a.txt"],
  [listFolder, { path: "Reports" }, listFolderContract, "/remote.php/dav/files/fake-nextcloud-username/Reports"],
  [createFolder, { path: "Reports" }, createFolderContract, "/remote.php/dav/files/fake-nextcloud-username/Reports"],
  [deleteFile, { path: "old.txt" }, deleteFileContract, "/remote.php/dav/files/fake-nextcloud-username/old.txt"],
  [share, { path: "Reports", expiresOn: "2027-01-31" }, shareContract, "/ocs/v2.php/apps/files_sharing/api/v1/shares"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "not_found"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
    [507, "quota_exceeded"],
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
    const e: any = await run(input, ctx({ connections: { nextcloud: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
