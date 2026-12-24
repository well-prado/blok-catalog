// openai/generate-image@1 against the fake OpenAI API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_KEY, REFUSED_PROMPT, UNKNOWN_MODEL, fakeImage, startFakeOpenAI } from "../fake/server";
import contract from "../nodes/v1/openai/generate-image/generate-image.contract.json";
import execute from "../nodes/v1/openai/generate-image/generate-image";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const PROMPT = "a red bicycle on a beach";
const conn = (over: Record<string, unknown> = {}) => ({ openai: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:draw", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("sends the prompt with gpt-image-2.6-sunburst and answers one png and the tokens", async () => {
  const out = await execute({ prompt: PROMPT }, ctx());
  expect(out).toEqual({ images: [{ contentBase64: fakeImage(0, PROMPT), contentType: "image/png" }], usage: { inputTokens: 10, outputTokens: 272, totalTokens: 282 } });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: "/v1/images/generations", body: { model: "gpt-image-2.6-sunburst", prompt: PROMPT, n: 1 } });
  expect(req.body).not.toHaveProperty("response_format");
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
});

test("n, size, quality, format, background and compression are passed on; webp is image/webp", async () => {
  const out = await execute({ prompt: PROMPT, n: 3, size: "1536x1024", quality: "low", format: "webp", background: "transparent", compression: 60 }, ctx());
  expect(out.images.map((i) => i.contentBase64)).toEqual([0, 1, 2].map((i) => fakeImage(i, PROMPT)));
  expect(out.images.every((i) => i.contentType === "image/webp")).toBe(true);
  expect(fake.requests[0]!.body).toMatchObject({ n: 3, size: "1536x1024", quality: "low", output_format: "webp", background: "transparent", output_compression: 60 });
});

test("a revised prompt comes back; no usage, no usage field; dall-e asks for b64_json", async () => {
  fake.script({ path: "/v1/images/generations", body: { created: 1, data: [{ b64_json: "QUJD", revised_prompt: "A red bicycle." }] } });
  const out = await execute({ prompt: PROMPT, model: "dall-e-3" }, ctx());
  expect(out).toEqual({ images: [{ contentBase64: "QUJD", contentType: "image/png", revisedPrompt: "A red bicycle." }] });
  expect(fake.requests[0]!.body.response_format).toBe("b64_json");
});

describe("refused before any request", () => {
  const nothingSent = async (input: any, c = ctx()) => {
    const e = await failure(execute(input, c));
    expect(fake.requests).toHaveLength(0);
    return e;
  };
  test("more than 4 images: invalid_input", async () => expect((await nothingSent({ prompt: PROMPT, n: 5 })).code).toBe("invalid_input"));
  test("a size that is not WIDTHxHEIGHT: invalid_input", async () => expect((await nothingSent({ prompt: PROMPT, size: "big" })).code).toBe("invalid_input"));
  test("an empty prompt: invalid_input", async () => expect((await nothingSent({ prompt: " " })).code).toBe("invalid_input"));
  test("no apiKey: unauthorized", async () =>
    expect((await nothingSent({ prompt: PROMPT }, ctx({ connections: conn({ apiKey: undefined }) }))).code).toBe("unauthorized"));
});

describe("errors", () => {
  const scripted = async (status: number, type: string, code: string | null = null) => {
    fake.script({ path: "/v1/images/generations", status, body: { error: { message: "said by OpenAI", type, param: null, code } } });
    return failure(execute({ prompt: PROMPT }, ctx()));
  };
  test("a prompt the safety system refuses: invalid_input, in its words", async () => {
    const e = await failure(execute({ prompt: REFUSED_PROMPT }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("moderation_blocked");
  });
  test("images over 5 MB together: invalid_input", async () => {
    const big = Buffer.alloc(2 * 1024 * 1024, 7).toString("base64");
    fake.script({ path: "/v1/images/generations", body: { data: [{ b64_json: big }, { b64_json: big }, { b64_json: big }] } });
    const e = await failure(execute({ prompt: PROMPT, n: 3 }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("5 MB");
  });
  test("an answer far over 5 MB: invalid_input, reading stops", async () => {
    fake.script({ path: "/v1/images/generations", body: { data: [{ b64_json: "A".repeat(8 * 1024 * 1024) }] } });
    expect((await failure(execute({ prompt: PROMPT }, ctx()))).code).toBe("invalid_input");
  });
  test("a wrong key: unauthorized", async () =>
    expect((await failure(execute({ prompt: PROMPT }, ctx({ connections: conn({ apiKey: "sk-wrong" }) })))).code).toBe("unauthorized"));
  test("403: forbidden (an unverified organization)", async () => expect((await scripted(403, "invalid_request_error")).code).toBe("forbidden"));
  test("an unknown model: not_found", async () => expect((await failure(execute({ prompt: PROMPT, model: UNKNOWN_MODEL }, ctx()))).code).toBe("not_found"));
  test("409: conflict", async () => expect((await scripted(409, "invalid_request_error")).code).toBe("conflict"));
  test("429 billing limit: quota_exceeded", async () => expect((await scripted(429, "billing_hard_limit_reached", "billing_hard_limit_reached")).code).toBe("quota_exceeded"));
  test("429: rate_limited", async () => expect((await failure(execute({ prompt: PROMPT, model: BUSY_MODEL }, ctx()))).code).toBe("rate_limited"));
  test("a 5xx: upstream_unavailable", async () => expect((await scripted(502, "server_error")).code).toBe("upstream_unavailable"));
  test("a 200 without base64 images: upstream_unavailable", async () => {
    fake.script({ path: "/v1/images/generations", body: { data: [{ url: "https://x.example/a.png" }] } });
    expect((await failure(execute({ prompt: PROMPT }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/images/generations", drop: true });
    expect((await failure(execute({ prompt: PROMPT }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    const down = ctx({ connections: conn({ apiBase: "http://127.0.0.1:1/v1" }) });
    expect((await failure(execute({ prompt: PROMPT }, down))).code).toBe("upstream_unavailable");
  });
});
