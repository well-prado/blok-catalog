// azure-vision/ocr@1 against the fake Image Analysis 4.0: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, PATH, startFakeAzureVision } from "../fake/server";
import contract from "../nodes/v1/azure-vision/ocr/ocr.contract.json";
import execute from "../nodes/v1/azure-vision/ocr/ocr";
import { failure, fits } from "./contract";

const fake = startFakeAzureVision();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ azureVision: { endpoint: fake.url, key: FAKE_KEY, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:ocr", attempt: 1, stepStarts: 1, connections });
// ASCII-only bytes: the fake kit reads a body as UTF-8 text.
const PNG = Buffer.from("GIF89a fake image bytes").toString("base64");

test("bytes: one POST of the raw bytes with the key in its header; the text, and each line with its polygon", async () => {
  const out = await execute({ contentBase64: PNG }, ctx());
  expect(out).toEqual({
    text: "BLOK CAFÉ\nTotal R$ 12,50",
    lines: [
      { text: "BLOK CAFÉ", polygon: [{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 110, y: 30 }, { x: 10, y: 30 }], confidence: 0.98 },
      { text: "Total R$ 12,50", polygon: [{ x: 10, y: 40 }, { x: 150, y: 40 }, { x: 150, y: 60 }, { x: 10, y: 60 }], confidence: 0.958 },
    ],
    width: 640,
    height: 480,
    modelVersion: "2023-10-01",
  });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect([r.method, r.path, Object.fromEntries(r.query)]).toEqual(["POST", PATH, { features: "read", "api-version": "2024-02-01" }]);
  expect(r.headers.get("ocp-apim-subscription-key")).toBe(FAKE_KEY);
  expect(r.headers.get("content-type")).toBe("application/octet-stream");
  expect(Buffer.from(String(r.body)).toString("base64")).toBe(PNG);
});

test("a url: JSON {url}; a data: URI is taken as bytes", async () => {
  await execute({ url: "https://example.com/receipt.jpg" }, ctx());
  expect(fake.requests[0]!.headers.get("content-type")).toBe("application/json");
  expect(fake.requests[0]!.body).toEqual({ url: "https://example.com/receipt.jpg" });
  await execute({ contentBase64: `data:image/png;base64,${PNG}` }, ctx());
  expect(fake.requests[1]!.headers.get("content-type")).toBe("application/octet-stream");
});

test("an image with no text: empty text and lines", async () => {
  expect(await execute({ url: "https://example.com/blank.png" }, ctx())).toEqual({ text: "", lines: [], width: 10, height: 10, modelVersion: "2023-10-01" });
});

test("apiBase wins over endpoint, and a trailing slash is fine", async () => {
  await execute({ url: "https://example.com/r.jpg" }, ctx(conn({ endpoint: "http://127.0.0.1:1", apiBase: `${fake.url}/` })));
  expect(fake.requests).toHaveLength(1);
});

test("refused before sending: both or neither, a url that is not http(s), not base64, over 5 MB", async () => {
  const big = Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64");
  const bad = [{}, { contentBase64: PNG, url: "https://x.y/a.png" }, { url: "file:///etc/passwd" }, { url: "not a url" }, { contentBase64: "%%%" }, { contentBase64: big }];
  for (const b of bad) expect((await failure(execute(b, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a connection without key or endpoint: a configuration error, nothing sent", async () => {
  for (const c of [{ azureVision: { endpoint: fake.url } }, { azureVision: { key: FAKE_KEY } }]) {
    const e: any = await execute({ url: "https://x.y/a.png" }, ctx(c)).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  }
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  const run = () => execute({ url: "https://example.com/r.jpg" }, ctx());

  test("a wrong key (401): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ url: "https://example.com/r.jpg" }, ctx(conn({ key: "wrong-vision-key" }))), contract, FAKE_KEY);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-vision-key");
  });

  test("400 InvalidImageUrl: invalid_input with the inner code", async () => {
    fake.script({ path: PATH, status: 400, body: { error: { code: "InvalidRequest", message: "Image URL is not accessible.", innererror: { code: "InvalidImageUrl", message: "x" } } } });
    expect(await failure(run(), contract, FAKE_KEY)).toMatchObject({ code: "invalid_input", message: "Image URL is not accessible. (InvalidImageUrl)" });
  });

  test("403 out of call volume quota: quota_exceeded", async () => {
    fake.script({ path: PATH, status: 403, body: { error: { code: "403", message: "Out of call volume quota for ComputerVision F0 pricing tier." } } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("quota_exceeded");
  });

  test("403 otherwise: forbidden", async () => {
    fake.script({ path: PATH, status: 403, body: { error: { code: "403", message: "Public access is disabled." } } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("forbidden");
  });

  test("404 (a wrong endpoint): not_found", async () => {
    fake.script({ path: PATH, status: 404, body: { error: { code: "404", message: "Resource not found" } } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("not_found");
  });

  test("429: rate_limited, with Retry-After", async () => {
    fake.script({ path: PATH, status: 429, body: { error: { code: "429", message: "Rate limit is exceeded." } } });
    const e = await failure(run(), contract, FAKE_KEY);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 500, body: { error: { code: "InternalServerError", message: "An unexpected error occurred." } } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ url: "https://x.y/a.png" }, ctx(conn({ endpoint: "http://127.0.0.1:1" }))), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });
});
