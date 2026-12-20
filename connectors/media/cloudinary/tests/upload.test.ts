// cloudinary/upload@1 against the fake Upload API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { FAKE_API_KEY, FAKE_CLOUD, FAKE_PNG_1X1, FAKE_SECRET, startFakeCloudinary } from "../fake/server";
import contract from "../nodes/v1/cloudinary/upload/upload.contract.json";
import execute, { stepPublicId } from "../nodes/v1/cloudinary/upload/upload";
import { failure, fits } from "./contract";

const fake = startFakeCloudinary();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({
  cloudinary: { cloudName: FAKE_CLOUD, apiKey: FAKE_API_KEY, apiSecret: FAKE_SECRET, apiBase: fake.url, ...over },
});
const ctx = (over: Record<string, unknown> = {}): any => ({ stepKey: "run_1:upload", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const PATH = `/v1_1/${FAKE_CLOUD}/image/upload`;
const form = (i = 0) => new URLSearchParams(fake.requests[i]!.body as string);

test("one signed POST with a data URI, a public id from the step and overwrite=false; the secret never sent", async () => {
  const out = await execute({ contentBase64: FAKE_PNG_1X1, folder: "avatars", tags: ["user", "profile"], transformation: "c_limit,w_1600" }, ctx());
  const id = `avatars/${stepPublicId("run_1:upload")}`;
  expect(out).toMatchObject({ status: "uploaded", publicId: id, format: "png", width: 1, height: 1, bytes: 70 });
  expect(out.url).toStartWith(`https://res.cloudinary.com/${FAKE_CLOUD}/image/upload/v`);
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect([r.method, r.path, r.headers.get("content-type")]).toEqual(["POST", PATH, "application/x-www-form-urlencoded"]);
  const f = form();
  expect(f.get("file")).toBe(`data:image/png;base64,${FAKE_PNG_1X1}`);
  expect(f.get("overwrite")).toBe("false");
  expect(f.get("public_id")).toBe(stepPublicId("run_1:upload"));
  expect(f.get("tags")).toBe("user,profile");
  expect(f.get("api_key")).toBe(FAKE_API_KEY);
  const signed = `folder=avatars&overwrite=false&public_id=${f.get("public_id")}&tags=user,profile&timestamp=${f.get("timestamp")}&transformation=c_limit,w_1600`;
  expect(f.get("signature")).toBe(createHash("sha1").update(signed + FAKE_SECRET).digest("hex"));
  expect(String(r.body)).not.toContain(FAKE_SECRET);
});

test("the same step again finds its image: status existing, nothing stored twice", async () => {
  const first = await execute({ contentBase64: FAKE_PNG_1X1 }, ctx());
  const again = await execute({ contentBase64: FAKE_PNG_1X1 }, ctx({ attempt: 2, stepStarts: 2 }));
  expect(again).toEqual({ ...first, status: "existing" });
  expect(fake.stored.size).toBe(1);
});

test("a publicId given is used as is; outside a run without one, Cloudinary picks an id", async () => {
  expect(await execute({ contentBase64: FAKE_PNG_1X1, publicId: "logo" }, ctx())).toMatchObject({ publicId: "logo" });
  const out = await execute({ contentBase64: FAKE_PNG_1X1 }, ctx({ stepKey: null, stepStarts: null }));
  expect(form(1).has("public_id")).toBe(false);
  expect(out.publicId).toStartWith("rnd");
});

test("a data URI and a JPEG are taken; mimeType for bytes it cannot sniff", async () => {
  await execute({ contentBase64: `data:image/png;base64,${FAKE_PNG_1X1}`, publicId: "a" }, ctx());
  expect(form(0).get("file")).toBe(`data:image/png;base64,${FAKE_PNG_1X1}`);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]).toString("base64");
  await execute({ contentBase64: jpeg, publicId: "b" }, ctx());
  expect(form(1).get("file")).toStartWith("data:image/jpeg;base64,");
  const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64");
  await execute({ contentBase64: svg, mimeType: "image/svg+xml", publicId: "c" }, ctx());
  expect(form(2).get("file")).toStartWith("data:image/svg+xml;base64,");
});

test("refused before sending: not base64, not an image without mimeType, over 5 MB", async () => {
  const big = Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64");
  for (const contentBase64 of ["%%%", Buffer.from("hello").toString("base64"), big])
    expect((await failure(execute({ contentBase64 }, ctx()), contract, FAKE_SECRET)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a connection without cloudName, apiKey or apiSecret: a configuration error, nothing sent", async () => {
  for (const missing of ["cloudName", "apiKey", "apiSecret"]) {
    const e: any = await execute({ contentBase64: FAKE_PNG_1X1 }, ctx({ connections: conn({ [missing]: undefined }) })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  }
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  const run = () => execute({ contentBase64: FAKE_PNG_1X1 }, ctx());

  test("a wrong secret (401 Invalid Signature): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ contentBase64: FAKE_PNG_1X1 }, ctx({ connections: conn({ apiSecret: "wrong-cloud-secret" }) })), contract, FAKE_SECRET);
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("Invalid Signature");
    expect(e.message).not.toContain("wrong-cloud-secret");
  });

  test("an unknown cloud name: not_found", async () => {
    expect((await failure(execute({ contentBase64: FAKE_PNG_1X1 }, ctx({ connections: conn({ cloudName: "nope" }) })), contract, FAKE_SECRET)).code).toBe("not_found");
  });

  test("400: invalid_input in Cloudinary's words", async () => {
    fake.script({ path: PATH, status: 400, body: { error: { message: "Invalid transformation component - x_y" } } });
    expect(await failure(run(), contract, FAKE_SECRET)).toMatchObject({ code: "invalid_input", message: "Invalid transformation component - x_y" });
  });

  test("403: forbidden", async () => {
    fake.script({ path: PATH, status: 403, body: { error: { message: "Upload preset must be whitelisted" } } });
    expect((await failure(run(), contract, FAKE_SECRET)).code).toBe("forbidden");
  });

  test("420 and 429: rate_limited", async () => {
    fake.script({ path: PATH, status: 420, body: { error: { message: "Rate Limit Exceeded" } } }, { path: PATH, status: 429 });
    for (let i = 0; i < 2; i++) expect((await failure(run(), contract, FAKE_SECRET)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 500, body: { error: { message: "General Error" } } });
    expect((await failure(run(), contract, FAKE_SECRET)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable; retrying finds the image if it was stored", async () => {
    fake.script({ path: PATH, drop: true });
    const e = await failure(run(), contract, FAKE_SECRET);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("retrying finds the image");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ contentBase64: FAKE_PNG_1X1 }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), contract, FAKE_SECRET)).code).toBe("upstream_unavailable");
  });
});
