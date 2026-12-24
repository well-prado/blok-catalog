// The sftp nodes against OpenSSH in Docker (fake/server.ts): one test per behaviour the contracts promise.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PASSWORD, startSftp } from "../fake/server";
import moveContract from "../nodes/v1/sftp/move-file/move-file.contract.json";
import putContract from "../nodes/v1/sftp/put-file/put-file.contract.json";
import deleteFile from "../nodes/v1/sftp/delete-file/delete-file";
import getFile from "../nodes/v1/sftp/get-file/get-file";
import listFiles from "../nodes/v1/sftp/list-files/list-files";
import moveFile from "../nodes/v1/sftp/move-file/move-file";
import putFile from "../nodes/v1/sftp/put-file/put-file";

let server: Awaited<ReturnType<typeof startSftp>>;
beforeAll(async () => void (server = await startSftp()), 60_000);
afterAll(() => server?.stop());

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:file", stepStarts: 1, connections: { sftp: { ...server.conn, ...conn } }, ...over });
let n = 0;
const fresh = () => `f${++n}`;
const put = (key: string, body = "a;b") => putFile({ key, body, createFolders: true }, ctx());
const names = async (folder: string) => (await listFiles({ folder }, ctx())).files.map((f) => f.name);
async function failure(p: Promise<unknown>, contract: { errors: string[] } = putContract) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}

describe("sftp/put-file@1 and get-file@1", () => {
  test("writes text and bytes, makes folders, and leaves no part file", async () => {
    const f = fresh();
    expect(await putFile({ key: `${f}/x/a.csv`, body: "olá", createFolders: true }, ctx())).toEqual({ key: `${f}/x/a.csv`, size: 4 });
    await putFile({ key: `${f}/x/b.bin`, contentBase64: "AAEC" }, ctx());
    expect(await getFile({ key: `${f}/x/a.csv`, as: "text" }, ctx())).toEqual({ key: `${f}/x/a.csv`, contentBase64: "b2zDoQ==", text: "olá", size: 4 });
    expect(await getFile({ key: `${f}/x/b.bin` }, ctx())).toEqual({ key: `${f}/x/b.bin`, contentBase64: "AAEC", size: 3 });
    expect(await names(`${f}/x`)).toEqual(["a.csv", "b.bin"]);
  });

  test("replaces the file; direct writes straight to it", async () => {
    const f = fresh();
    await put(`${f}/a`, "first");
    await put(`${f}/a`, "second");
    expect((await getFile({ key: `${f}/a`, as: "text" }, ctx())).text).toBe("second");
    await putFile({ key: `${f}/a`, body: "3", direct: true }, ctx());
    expect((await getFile({ key: `${f}/a`, as: "text" }, ctx())).text).toBe("3");
  });

  test("refusals", async () => {
    const f = fresh();
    expect((await failure(getFile({ key: "none.csv" }, ctx()))).code).toBe("not_found");
    expect((await failure(putFile({ key: `${f}/no/a`, body: "x" }, ctx()))).code).toBe("not_found");
    expect((await failure(putFile({ key: "/a", body: "x" }, ctx({}, { root: "/" })))).code).toBe("forbidden");
    expect((await failure(putFile({ key: "a", body: "x", contentBase64: "AA==" }, ctx()))).code).toBe("invalid_input");
    expect((await failure(putFile({ key: "a", body: "x".repeat(5 * 1024 * 1024 + 1) }, ctx()))).code).toBe("sftp_too_large");
    server.exec("sh", "-c", "head -c 6000000 /dev/zero > /home/blok/upload/big && chown 1001 /home/blok/upload/big");
    expect((await failure(getFile({ key: "big" }, ctx()))).code).toBe("sftp_too_large");
  });

  test("a key stays below the root", async () => {
    for (const key of ["../x", "a/../../x", "/../x"]) expect((await failure(getFile({ key }, ctx()))).code).toBe("invalid_input");
    await put("rooted");
    expect((await getFile({ key: "/rooted" }, ctx())).size).toBe(3); // an absolute key is below it too
  });
});

describe("the connection", () => {
  test("a wrong password, no server", async () => {
    expect((await failure(getFile({ key: "a" }, ctx({}, { password: "wrong-one" })))).code).toBe("unauthorized");
    expect((await failure(getFile({ key: "a" }, ctx({}, { port: 9 })))).code).toBe("upstream_unavailable");
  });

  test("another server's key: refused before the password is sent, naming the key it saw", async () => {
    const e: any = await getFile({ key: "a" }, ctx({}, { hostFingerprint: "SHA256:other", password: "wrong-one" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).toContain(server.conn.hostFingerprint);
    expect(((await getFile({ key: "a" }, ctx({}, { hostFingerprint: "" })).catch((e) => e)) as Error).message).toContain("ssh-keyscan");
  });

  test("signs in with a private key", async () => {
    server.exec("sh", "-c", "rm -f /tmp/k /tmp/k.pub; ssh-keygen -q -t ed25519 -N '' -f /tmp/k; mkdir -p /home/blok/.ssh; cp /tmp/k.pub /home/blok/.ssh/authorized_keys; chown -R 1001 /home/blok/.ssh; chmod 700 /home/blok/.ssh; chmod 600 /home/blok/.ssh/authorized_keys");
    const privateKey = `${server.exec("cat", "/tmp/k")}\n`.replaceAll("\n", "\\n"); // as a shell binds it
    expect((await listFiles({}, ctx({}, { password: undefined, privateKey }))).files.length).toBeGreaterThan(0);
  });
});

describe("sftp/list-files@1", () => {
  test("names, sizes, a pattern and a limit", async () => {
    const f = fresh();
    for (const k of ["b.csv", "a.csv", "a.txt", "sub/c.csv"]) await put(`${f}/${k}`);
    const all = await listFiles({ folder: f }, ctx());
    expect(all.files.map((x) => [x.key, x.type])).toEqual([[`${f}/a.csv`, "file"], [`${f}/a.txt`, "file"], [`${f}/b.csv`, "file"], [`${f}/sub`, "folder"]]);
    expect(all.files[0]).toMatchObject({ size: 3, modifiedAt: expect.stringMatching(/^20\d\d-/) as any });
    expect((await listFiles({ folder: `${f}/`, pattern: "*.csv", limit: 1 }, ctx()))).toMatchObject({ files: [{ key: `${f}/a.csv` }], more: true });
    expect((await failure(listFiles({ folder: "nope" }, ctx()))).code).toBe("not_found");
  });
});

describe("sftp/move-file@1 and delete-file@1", () => {
  test("moves once; a replay that finds it moved says so", async () => {
    const f = fresh();
    await put(`${f}/a`);
    const step = { key: `${f}/a`, to: `${f}/done/a`, createFolders: true };
    expect(await moveFile(step, ctx())).toEqual({ key: `${f}/done/a`, moved: true });
    expect(await moveFile(step, ctx({ stepStarts: 2 }))).toEqual({ key: `${f}/done/a`, moved: true });
    expect((await failure(moveFile(step, ctx()), moveContract)).code).toBe("not_found");
  });

  test("does not write over a file unless told to", async () => {
    const f = fresh();
    await put(`${f}/a`, "new");
    await put(`${f}/b`, "old");
    expect((await failure(moveFile({ key: `${f}/a`, to: `${f}/b` }, ctx()), moveContract)).code).toBe("conflict");
    await moveFile({ key: `${f}/a`, to: `${f}/b`, overwrite: true }, ctx());
    expect((await getFile({ key: `${f}/b`, as: "text" }, ctx())).text).toBe("new");
  });

  test("deletes; a missing file is a success; a folder is refused", async () => {
    const f = fresh();
    await put(`${f}/a`);
    expect(await deleteFile({ key: `${f}/a` }, ctx())).toEqual({ key: `${f}/a`, deleted: true });
    expect(await deleteFile({ key: `${f}/a` }, ctx())).toEqual({ key: `${f}/a`, deleted: false });
    expect((await failure(deleteFile({ key: f }, ctx()))).code).toBe("invalid_input");
  });
});
