// The s3 nodes against a real S3 implementation: a MinIO server in Docker, started for this file and removed after.
// Proves what the fake cannot: SigV4 signing, binary bodies, and presigned URLs a plain fetch can use.
// Skipped when Docker or the image is not on this machine. The image is pgsty/silo, MinIO's community fork:
// minio/minio is no longer pullable from Docker Hub.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import putObject from "../nodes/v1/s3/put-object/put-object";
import getObject from "../nodes/v1/s3/get-object/get-object";
import deleteObject from "../nodes/v1/s3/delete-object/delete-object";
import presign from "../nodes/v1/s3/presign/presign";
import listObjects from "../nodes/v1/s3/list-objects/list-objects";
import statObject from "../nodes/v1/s3/stat-object/stat-object";
import copyObject from "../nodes/v1/s3/copy-object/copy-object";

const IMAGE = "docker.io/pgsty/silo:RELEASE.2026-09-16T00-00-00Z";
const USER = "blokcat";
const PASSWORD = "blokcat-test-only";
const BUCKET = "blok";
const NAME = `blokcat-minio-${crypto.randomUUID().slice(0, 8)}`;
const docker = (...args: string[]) => Bun.spawnSync(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
const ready = docker("image", "inspect", IMAGE).exitCode === 0;

let endpoint = "";
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:store",
  attempt: 1,
  stepStarts: 1,
  connections: { s3: { accessKeyId: USER, secretAccessKey: PASSWORD, bucket: BUCKET, region: "us-east-1", endpoint, ...over } },
});

describe.skipIf(!ready)(`against MinIO in Docker (${IMAGE})`, () => {
  beforeAll(async () => {
    const run = docker("run", "-d", "--rm", "--name", NAME, "-p", "127.0.0.1::9000",
      "-e", `MINIO_ROOT_USER=${USER}`, "-e", `MINIO_ROOT_PASSWORD=${PASSWORD}`, IMAGE, "server", "/data");
    if (run.exitCode !== 0) throw new Error(`docker run failed: ${run.stderr}`);
    endpoint = `http://${String(docker("port", NAME, "9000").stdout).trim().split("\n")[0]}`;
    // The bucket, with the mc inside the image, once the server answers.
    for (let i = 0; i < 60; i++) {
      const mb = docker("exec", "-e", `MC_HOST_local=http://${USER}:${PASSWORD}@127.0.0.1:9000`, NAME, "mc", "mb", "--quiet", `local/${BUCKET}`);
      if (mb.exitCode === 0) return;
      await Bun.sleep(500);
    }
    throw new Error(`MinIO did not come up in ${NAME}`);
  }, 60_000);
  afterAll(() => void docker("rm", "-f", NAME)); // this file's container only

  test("text round trip", async () => {
    expect(await putObject({ key: "notes/a.txt", text: "olá, minio", contentType: "text/plain" }, ctx())).toEqual({ key: "notes/a.txt", size: 11 });
    expect(await getObject({ key: "notes/a.txt" }, ctx())).toEqual({ key: "notes/a.txt", size: 11, contentBase64: Buffer.from("olá, minio").toString("base64"), text: "olá, minio" });
  });

  test("binary round trip through base64: every byte value survives", async () => {
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    await putObject({ key: "all-bytes.bin", base64: bytes.toString("base64") }, ctx());
    expect(await getObject({ key: "all-bytes.bin", as: "base64" }, ctx())).toEqual({
      key: "all-bytes.bin",
      size: 256,
      contentBase64: bytes.toString("base64"),
      base64: bytes.toString("base64"),
    });
  });

  test("delete, then get: not_found; a second delete still succeeds", async () => {
    await putObject({ key: "gone.txt", text: "x" }, ctx());
    expect(await deleteObject({ key: "gone.txt" }, ctx())).toEqual({ key: "gone.txt", deleted: true });
    expect(await getObject({ key: "gone.txt" }, ctx()).catch((e) => e.code)).toBe("not_found");
    expect(await deleteObject({ key: "gone.txt" }, ctx())).toEqual({ key: "gone.txt", deleted: true });
  });

  test("a presigned PUT uploads with a plain fetch, and a presigned GET downloads it", async () => {
    const up = await presign({ key: "direct.txt", method: "PUT", expiresIn: 60 }, ctx());
    expect((await fetch(up.url, { method: "PUT", body: "from the browser" })).status).toBe(200);
    expect(await getObject({ key: "direct.txt" }, ctx())).toMatchObject({ text: "from the browser" });
    const down = await presign({ key: "direct.txt", method: "GET", expiresIn: 60 }, ctx());
    expect(await (await fetch(down.url)).text()).toBe("from the browser");
  });

  test("a wrong secret: unauthorized (SignatureDoesNotMatch), without the secret", async () => {
    const e: any = await getObject({ key: "notes/a.txt" }, ctx({ secretAccessKey: "not-the-secret-key" })).catch((e) => e);
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("SignatureDoesNotMatch");
    expect(e.message).not.toContain("not-the-secret-key");
  });

  test("a wrong access key: unauthorized; a missing bucket: not_found", async () => {
    expect(await getObject({ key: "a" }, ctx({ accessKeyId: "nobody" })).catch((e) => e.code)).toBe("unauthorized");
    expect(await putObject({ key: "a", text: "x" }, ctx({ bucket: "no-such-bucket" })).catch((e) => e.code)).toBe("not_found");
  });

  test("list, stat, copy and move", async () => {
    for (const k of ["l/1 é.txt", "l/2.txt", "l/3.txt"]) await putObject({ key: k, text: "olá", contentType: "text/markdown" }, ctx());
    const page = await listObjects({ prefix: "l/", limit: 2 }, ctx());
    expect(page.objects.map((o) => [o.key, o.size])).toEqual([["l/1 é.txt", 4], ["l/2.txt", 4]]);
    expect((await listObjects({ prefix: "l/", after: page.next! }, ctx())).objects.map((o) => o.key)).toEqual(["l/3.txt"]);
    expect(await copyObject({ from: "l/1 é.txt", to: "l/copy.txt", move: true }, ctx())).toEqual({ key: "l/copy.txt", size: 4 });
    expect(await statObject({ key: "l/copy.txt" }, ctx())).toMatchObject({ exists: true, size: 4, contentType: "text/markdown" });
    expect(await statObject({ key: "l/1 é.txt" }, ctx())).toMatchObject({ exists: false });
    expect((await getObject({ key: "l/copy.txt" }, ctx())).text).toBe("olá");
    const none = await copyObject({ from: "l/none", to: "x" }, ctx()).catch((e) => e.code);
    expect(none).toBe("not_found");
  });
});
