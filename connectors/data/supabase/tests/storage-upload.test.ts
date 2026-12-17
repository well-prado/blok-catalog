// supabase/storage-upload@1 against the fake Storage: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, TAKEN_OBJECT, startFakeSupabase } from "../fake/server";
import contract from "../nodes/v1/supabase/storage-upload/storage-upload.contract.json";
import execute from "../nodes/v1/supabase/storage-upload/storage-upload";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeSupabase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>) => failure(p, contract.errors);
const taken = { bucket: "avatars", path: TAKEN_OBJECT.slice("avatars/".length), content: "new" };

test("uploads text once, without overwriting, and answers the object's id", async () => {
  const out = await execute({ bucket: "avatars", path: "users/42/note.txt", content: "hello" }, ctx());
  expect(out).toEqual({ status: "uploaded", bucket: "avatars", path: "users/42/note.txt", id: expect.any(String) });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/storage/v1/object/avatars/users/42/note.txt", body: "hello" });
  expect(r.headers.get("x-upsert")).toBe("false");
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  expect(fake.objects.get("avatars/users/42/note.txt")).toMatchObject({ body: "hello", contentType: "text/plain;charset=UTF-8" });
});

test("base64 content is sent as its bytes, with the content type given", async () => {
  const content = Buffer.from("café ☕").toString("base64");
  await execute({ bucket: "avatars", path: "a.txt", content, encoding: "base64", contentType: "text/markdown" }, ctx());
  expect(fake.objects.get("avatars/a.txt")).toMatchObject({ body: "café ☕", contentType: "text/markdown" });
});

test("base64 with no content type goes as application/octet-stream", async () => {
  await execute({ bucket: "avatars", path: "b.bin", content: "AAEC", encoding: "base64" }, ctx());
  expect(fake.requests[0]!.headers.get("content-type")).toBe("application/octet-stream");
});

test("each path segment is encoded, the slashes kept", async () => {
  const out = await execute({ bucket: "avatars", path: "my files/r&d #1.txt", content: "x" }, ctx());
  expect(fake.requests[0]!.path).toBe("/storage/v1/object/avatars/my%20files/r%26d%20%231.txt");
  expect(out.path).toBe("my files/r&d #1.txt");
  expect(fake.objects.has("avatars/my files/r&d #1.txt")).toBe(true);
});

test("upsert overwrites, on a replayed step too", async () => {
  const out = await execute({ ...taken, upsert: true }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toMatchObject({ status: "uploaded", id: "00000000-0000-4000-8000-000000000001" });
  expect(fake.requests[0]!.headers.get("x-upsert")).toBe("true");
  expect(fake.objects.get(TAKEN_OBJECT)!.body).toBe("new");
});

test("a replayed step finding the object there answers maybe_uploaded and keeps it", async () => {
  const out = await execute(taken, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_uploaded", bucket: "avatars", path: "taken.txt" });
  fitsContract(out, contract.output);
  expect(fake.objects.get(TAKEN_OBJECT)!.body).toBe("old");
});

test("a replayed step whose first try never landed uploads", async () => {
  const out = await execute({ bucket: "avatars", path: "late.txt", content: "x" }, ctx({ stepStarts: 3 }));
  expect(out).toMatchObject({ status: "uploaded" });
});

describe("errors", () => {
  test("an object already there, on a first start: supabase_refused", async () => {
    const e = await fail(execute(taken, ctx()));
    expect(e).toMatchObject({ code: "supabase_refused", message: "The resource already exists" });
  });

  test("an unknown bucket (HTTP 400, statusCode 404): supabase_not_found", async () => {
    const e = await fail(execute({ bucket: "nope", path: "a.txt", content: "x" }, ctx()));
    expect(e).toMatchObject({ code: "supabase_not_found", message: "Bucket not found" });
  });

  test("a plain HTTP 404 is supabase_not_found too", async () => {
    fake.script({ path: "/storage/v1/object/avatars/a.txt", status: 404, body: { error: "not_found", message: "Bucket not found" } });
    expect((await fail(execute({ bucket: "avatars", path: "a.txt", content: "x" }, ctx()))).code).toBe("supabase_not_found");
  });

  test("content that is not base64: supabase_refused, nothing sent", async () => {
    const e = await fail(execute({ bucket: "avatars", path: "a.bin", content: "not base64!", encoding: "base64" }, ctx()));
    expect(e.code).toBe("supabase_refused");
    expect(fake.requests).toHaveLength(0);
  });

  test("429: supabase_rate_limited", async () => {
    fake.script({ path: "/storage/v1/object/avatars/a.txt", status: 429 });
    expect((await fail(execute({ bucket: "avatars", path: "a.txt", content: "x" }, ctx()))).code).toBe("supabase_rate_limited");
  });

  test("a 5xx: supabase_unreachable, the file may have been uploaded", async () => {
    fake.script({ path: "/storage/v1/object/avatars/a.txt", status: 500, body: { statusCode: "500", error: "internal", message: "boom" } });
    const e = await fail(execute({ bucket: "avatars", path: "a.txt", content: "x" }, ctx()));
    expect(e.code).toBe("supabase_unreachable");
    expect(e.message).toContain("may have");
  });

  test("a dropped connection: supabase_unreachable", async () => {
    fake.script({ path: "/storage/v1/object/avatars/a.txt", drop: true });
    expect((await fail(execute({ bucket: "avatars", path: "a.txt", content: "x" }, ctx()))).code).toBe("supabase_unreachable");
  });
});
