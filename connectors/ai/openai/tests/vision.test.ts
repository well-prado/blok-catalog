// The openai nodes against the fake OpenAI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/vision";
import describeImage from "../nodes/v1/openai/describe-image/describe-image";
import describeImageContract from "../nodes/v1/openai/describe-image/describe-image.contract.json";
import editImage from "../nodes/v1/openai/edit-image/edit-image";
import editImageContract from "../nodes/v1/openai/edit-image/edit-image.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-openai-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { openai: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("openai/describe-image@1", () => {
  const input = { model: "gpt-6-mini", prompt: "What does it say?", images: [ { contentBase64: "iVBORw0KGgo=" }, { url: "https://example.com/a.png" } ], detail: "high" };

  test("POST /chat/completions: what it sends and what it answers", async () => {
    const out = await describeImage(input as any, ctx());
    expect(out).toEqual({ text: "{\"total\":10}", finishReason: "stop", usage: { inputTokens: 90, outputTokens: 5 } } as any);
    fits(out, describeImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/chat/completions");
    expect(req.body).toEqual({ model: "gpt-6-mini", messages: [ { role: "user", content: [ { type: "text", text: "What does it say?" }, { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=", detail: "high" } }, { type: "image_url", image_url: { url: "https://example.com/a.png", detail: "high" } } ] } ] });
  });

  test("with a shape: the JSON parsed", async () => {
    const out = await describeImage({ model: "gpt-6-mini", images: [{ url: "https://example.com/a.png" }], jsonSchema: { type: "object" } }, ctx());
    expect(out.json).toEqual({ total: 10 });
  });
});

describe("openai/edit-image@1", () => {
  const input = { prompt: "Make it blue", images: [ { contentBase64: "iVBORw0KGgo=" } ], format: "webp" };

  test("POST /images/edits: what it sends and what it answers", async () => {
    const out = await editImage(input as any, ctx());
    expect(out).toEqual({ contentBase64: "aGk=", contentType: "image/webp", usage: { inputTokens: 9, outputTokens: 8 } } as any);
    fits(out, editImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/images/edits");
  });

  test("the fields go as a form, with the default model", async () => {
    await editImage(input as any, ctx());
    const sent = String(fake.requests[0]!.body);
    for (const x of ['name="model"', "gpt-image-2.6-sunburst", 'name="image[]"; filename="0.png"', 'name="output_format"']) expect(sent).toContain(x);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [describeImage, { model: "gpt-6-mini", prompt: "What does it say?", images: [ { contentBase64: "iVBORw0KGgo=" }, { url: "https://example.com/a.png" } ], detail: "high" }, describeImageContract, "/chat/completions"],
  [editImage, { prompt: "Make it blue", images: [ { contentBase64: "iVBORw0KGgo=" } ], format: "webp" }, editImageContract, "/images/edits"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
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
});
