// The recipe ejected into a real app with the s3 connector, run under blokctl dev --workers against its fake: a signed-in user
// gets a presigned PUT URL, uploads straight to the bucket, confirms, and gets a short download link.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_ACCESS_KEY, FAKE_BUCKET, FAKE_SECRET, startFakeS3 } from "../../../connectors/storage/s3/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

describe.skipIf(!hasBlokctl)("file-upload", () => {
  const s3 = startFakeS3();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("file-upload", {
      connections: {
        s3: {
          provider: "s3",
          fields: { accessKeyId: FAKE_ACCESS_KEY, secretAccessKey: FAKE_SECRET, bucket: FAKE_BUCKET, region: "us-east-1", endpoint: s3.url },
        },
      },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    s3.stop();
  });

  const call = async (method: string, path: string, user: string | null, body?: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (user) headers.authorization = `Bearer dev:${user}`;
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const start = (user: string, over: Record<string, unknown> = {}) =>
    call("POST", "/uploads", user, { filename: "nota.txt", contentType: "text/plain", size: 11, ...over });
  // What a browser does with the URL. The fake checks no signature, only the access key in an Authorization header,
  // which a presigned URL carries in its query instead: the test adds it.
  const put = (url: string, body: string, contentType = "text/plain") =>
    fetch(url, { method: "PUT", headers: { "content-type": contentType, authorization: `AWS4-HMAC-SHA256 Credential=${FAKE_ACCESS_KEY}/x` }, body });

  test("an upload URL, the PUT straight to the bucket, the confirm, and a download link", async () => {
    const res = await start("ana");
    const id = res.body.id;
    expect(res.status).toBe(201);
    expect(id).toMatch(/^up_/);
    expect(res.body.status).toBe("pending");
    expect(res.body.upload.method).toBe("PUT");
    expect(res.body.upload.headers).toEqual({ "Content-Type": "text/plain" });
    const url = new URL(res.body.upload.url);
    expect(url.pathname).toBe(`/${FAKE_BUCKET}/uploads/ana/${id}`);
    expect(url.searchParams.get("X-Amz-Credential")).toStartWith(`${FAKE_ACCESS_KEY}/`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.toString()).not.toContain(FAKE_SECRET);

    const pending = (await call("GET", `/uploads/${id}`, "ana")).body;
    expect(pending.status).toBe("pending");
    expect(pending).not.toHaveProperty("downloadUrl");
    expect((await put(res.body.upload.url, "hello world")).ok).toBe(true);

    const done = await call("POST", `/uploads/${id}/complete`, "ana");
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ id, filename: "nota.txt", contentType: "text/plain", size: 11, status: "ready" });
    const readyAt = done.body.readyAt;
    expect(typeof readyAt).toBe("string");

    const again = await call("POST", `/uploads/${id}/complete`, "ana"); // confirming twice changes nothing
    expect(again.status).toBe(200);
    expect(again.body.readyAt).toBe(readyAt);

    const got = await call("GET", `/uploads/${id}`, "ana");
    expect(got.body).toMatchObject({ status: "ready", size: 11 });
    const link = new URL(got.body.downloadUrl);
    expect(link.pathname).toBe(`/${FAKE_BUCKET}/uploads/ana/${id}`);
    expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(typeof got.body.downloadExpiresAt).toBe("string");
  }, 20_000);

  test("confirming before the file is in the bucket is a 409 and leaves it pending", async () => {
    const { body } = await start("early");
    const res = await call("POST", `/uploads/${body.id}/complete`, "early");
    expect(res.status).toBe(409);
    expect((await call("GET", `/uploads/${body.id}`, "early")).body.status).toBe("pending");
  });

  test("a file of another size than declared is deleted and refused", async () => {
    const { body } = await start("big", { size: 5 });
    await put(body.upload.url, "much more than five bytes");
    const res = await call("POST", `/uploads/${body.id}/complete`, "big");
    expect(res).toMatchObject({ status: 422, body: { error: "size_mismatch" } });
    expect(s3.objects.has(`uploads/big/${body.id}`)).toBe(false);
    expect((await call("GET", `/uploads/${body.id}`, "big")).body.status).toBe("pending");
  });

  test("another user's upload is a 404, and every route needs a signed-in user", async () => {
    const { body } = await start("owner");
    await put(body.upload.url, "hello world");
    expect((await call("POST", `/uploads/${body.id}/complete`, "intruder")).status).toBe(404);
    expect((await call("GET", `/uploads/${body.id}`, "intruder")).status).toBe(404);
    expect((await call("GET", `/uploads/up_nope`, "owner")).status).toBe(404);
    expect((await start("owner")).status).toBe(201);
    expect((await call("POST", "/uploads", null, { filename: "a", contentType: "text/plain", size: 1 })).status).toBe(401);
  });

  test("a size over 10 MB or a malformed content type is refused before anything is signed", async () => {
    expect((await start("limits", { size: 10_485_761 })).status).toBe(422);
    expect((await start("limits", { contentType: "text/plain\r\nx-evil: 1" })).status).toBe(422);
  });

  test("while the bucket is down the confirm is retried in the background until the upload is ready", async () => {
    const { body } = await start("outage");
    await put(body.upload.url, "hello world");
    s3.script({ method: "GET", path: `/${FAKE_BUCKET}/uploads/outage/${body.id}`, status: 500, times: 2 });
    const res = await call("POST", `/uploads/${body.id}/complete`, "outage");
    expect([202, 503]).toContain(res.status);
    expect((await call("GET", `/uploads/${body.id}`, "outage")).body.status).toBe("pending");
    await eventually(async () => (await call("GET", `/uploads/${body.id}`, "outage")).body.status === "ready", 30_000);
  }, 40_000);
});
