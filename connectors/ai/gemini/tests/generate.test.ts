// gemini/generate@1 against the fake Gemini API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_KEY, UNKNOWN_MODEL, startFakeGemini } from "../fake/server";
import contract from "../nodes/v1/gemini/generate/generate.contract.json";
import execute from "../nodes/v1/gemini/generate/generate";

const fake = startFakeGemini();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const MODEL = "fake-flash";
const PATH = `/v1beta/models/${MODEL}:generateContent`;
const conn = (over: Record<string, unknown> = {}) => ({ gemini: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1beta`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ask", attempt: 1, stepStarts: 1, connections: conn(), ...over });

// The thrown error: a declared code, retryable unless refused, never carrying the key.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(e.code !== "gemini_refused");
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("a prompt: one call with the key in the header, never in the URL; answers text, finish reason and usage", async () => {
  const out = await execute({ model: MODEL, prompt: "hello there", systemInstruction: "be brief", maxTokens: 50 }, ctx());
  expect(out).toEqual({ text: "echo: hello there", finishReason: "STOP", usage: { inputTokens: 4, outputTokens: 3 } });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: PATH,
    body: {
      contents: [{ role: "user", parts: [{ text: "hello there" }] }],
      systemInstruction: { parts: [{ text: "be brief" }] },
      generationConfig: { maxOutputTokens: 50 },
    },
  });
  expect(req.headers.get("x-goog-api-key")).toBe(FAKE_KEY);
  expect(req.query.size).toBe(0);
});

test("contents are sent as given, and win over prompt; a models/ prefix is kept as is", async () => {
  const contents = [
    { role: "user", parts: [{ text: "hi" }] },
    { role: "model", parts: [{ text: "hello" }] },
    { role: "user", parts: [{ text: "how are you" }] },
  ];
  const out = await execute({ model: `models/${MODEL}`, contents, prompt: "ignored" }, ctx());
  expect(out.text).toBe("echo: how are you");
  expect(fake.requests[0]).toMatchObject({ path: PATH, body: { contents } });
});

test("with jsonSchema: asks for JSON fitting it and answers the parsed json", async () => {
  const jsonSchema = { type: "object", properties: { city: { type: "string" }, days: { type: "integer" } }, required: ["city", "days"] };
  const out = await execute({ model: MODEL, prompt: "plan", jsonSchema }, ctx());
  expect(out.json).toEqual({ city: "text", days: 1 });
  expect(JSON.parse(out.text)).toEqual(out.json);
  fitsContract(out);
  expect(fake.requests[0]!.body.generationConfig).toEqual({ responseMimeType: "application/json", responseJsonSchema: jsonSchema });
});

test("a reply cut by maxTokens is an answer with finishReason MAX_TOKENS, not an error, and no json", async () => {
  const out = await execute({ model: MODEL, prompt: "one two three four", maxTokens: 2 }, ctx());
  expect(out).toEqual({ text: "echo: one", finishReason: "MAX_TOKENS", usage: { inputTokens: 4, outputTokens: 2 } });
  const cutJson = await execute({ model: MODEL, prompt: "x", maxTokens: 2, jsonSchema: { type: "object", properties: { a: { type: "string" } } } }, ctx());
  expect(cutJson.finishReason).toBe("MAX_TOKENS");
  expect(cutJson).not.toHaveProperty("json");
});

test("thought parts stay out of text, and thinking tokens count as output", async () => {
  fake.script({
    path: PATH,
    body: {
      candidates: [{ content: { role: "model", parts: [{ text: "thinking...", thought: true }, { text: "answer" }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 1, thoughtsTokenCount: 40, totalTokenCount: 44 },
    },
  });
  expect(await execute({ model: MODEL, prompt: "x" }, ctx())).toEqual({ text: "answer", finishReason: "STOP", usage: { inputTokens: 3, outputTokens: 41 } });
});

test("a reply stopped for safety is an answer with that finish reason", async () => {
  fake.script({
    path: PATH,
    body: { candidates: [{ finishReason: "SAFETY", index: 0 }], usageMetadata: { promptTokenCount: 3, totalTokenCount: 3 } },
  });
  expect(await execute({ model: MODEL, prompt: "x" }, ctx())).toEqual({ text: "", finishReason: "SAFETY", usage: { inputTokens: 3, outputTokens: 0 } });
});

test("no apiKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ model: MODEL, prompt: "x" }, ctx({ connections: { gemini: { apiBase: `${fake.url}/v1beta` } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a prompt Gemini blocks outright: gemini_refused, with the block reason", async () => {
    fake.script({ path: PATH, body: { promptFeedback: { blockReason: "PROHIBITED_CONTENT" }, usageMetadata: { promptTokenCount: 3 } } });
    const e = await failure(execute({ model: MODEL, prompt: "x" }, ctx()));
    expect(e.code).toBe("gemini_refused");
    expect(e.message).toContain("PROHIBITED_CONTENT");
  });

  test("neither prompt nor contents: gemini_refused, in Gemini's words", async () => {
    const e = await failure(execute({ model: MODEL }, ctx()));
    expect(e.code).toBe("gemini_refused");
    expect(e.message).toContain("contents is not specified");
  });

  test("429: gemini_rate_limited, retryable, with Gemini's retry delay", async () => {
    const e = await failure(execute({ model: BUSY_MODEL, prompt: "x" }, ctx()));
    expect(e.code).toBe("gemini_rate_limited");
    expect(e.message).toContain("retry after 7 s");
  });

  test("503: gemini_overloaded, retryable", async () => {
    fake.script({ path: PATH, status: 503, body: { error: { code: 503, message: "The model is overloaded. Please try again later.", status: "UNAVAILABLE" } } });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("gemini_overloaded");
  });

  test("an unknown model: gemini_refused", async () => {
    expect((await failure(execute({ model: UNKNOWN_MODEL, prompt: "x" }, ctx()))).code).toBe("gemini_refused");
  });

  test("a wrong key: gemini_refused, and the message does not carry it", async () => {
    const e = await failure(execute({ model: MODEL, prompt: "x" }, ctx({ connections: conn({ apiKey: "wrong-key-1234" }) })));
    expect(e.code).toBe("gemini_refused");
    expect(e.message).toContain("API key not valid");
    expect(e.message).not.toContain("wrong-key");
  });

  test("a 500: gemini_unreachable", async () => {
    fake.script({ path: PATH, status: 500, body: { error: { code: 500, message: "Internal error encountered.", status: "INTERNAL" } } });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("gemini_unreachable");
  });

  test("a dropped connection: gemini_unreachable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("gemini_unreachable");
  });

  test("nothing listening: gemini_unreachable", async () => {
    const down = conn({ apiBase: "http://127.0.0.1:1/v1beta" });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx({ connections: down })))).code).toBe("gemini_unreachable");
  });
});
