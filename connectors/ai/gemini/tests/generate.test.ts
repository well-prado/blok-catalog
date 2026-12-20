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

// The thrown error: a declared code, retryable as the contract says, never carrying the key.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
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
  expect(out).toEqual({ text: "echo: hello there", finishReason: "STOP", stopReason: "STOP", usage: { inputTokens: 4, outputTokens: 3, input: 4, output: 3 } });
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
  expect(out).toEqual({ text: "echo: one", finishReason: "MAX_TOKENS", stopReason: "MAX_TOKENS", usage: { inputTokens: 4, outputTokens: 2, input: 4, output: 2 } });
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
  expect(await execute({ model: MODEL, prompt: "x" }, ctx())).toEqual({ text: "answer", finishReason: "STOP", stopReason: "STOP", usage: { inputTokens: 3, outputTokens: 41, input: 3, output: 41 } });
});

test("a reply stopped for safety is an answer with that finish reason", async () => {
  fake.script({
    path: PATH,
    body: { candidates: [{ finishReason: "SAFETY", index: 0 }], usageMetadata: { promptTokenCount: 3, totalTokenCount: 3 } },
  });
  expect(await execute({ model: MODEL, prompt: "x" }, ctx())).toEqual({ text: "", finishReason: "SAFETY", stopReason: "SAFETY", usage: { inputTokens: 3, outputTokens: 0, input: 3, output: 0 } });
});

test("no apiKey in the connection: unauthorized, nothing sent", async () => {
  const e = await failure(execute({ model: MODEL, prompt: "x" }, ctx({ connections: { gemini: { apiBase: `${fake.url}/v1beta` } } })));
  expect(e.code).toBe("unauthorized");
  expect(fake.requests).toHaveLength(0);
});

test("llm/chat@1 names: messages become contents (assistant as model, system into the instruction), schema works as jsonSchema", async () => {
  const schema = { type: "object", properties: { ok: { type: "boolean" } } };
  const messages = [
    { role: "system", content: "be brief" },
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "how are you" },
  ];
  const out = await execute({ model: MODEL, messages, schema, temperature: 0.3 }, ctx());
  expect(out.json).toEqual({ ok: true });
  expect(out.stopReason).toBe("STOP");
  expect(fake.requests[0]!.body).toMatchObject({
    contents: [
      { role: "user", parts: [{ text: "hi" }] },
      { role: "model", parts: [{ text: "hello" }] },
      { role: "user", parts: [{ text: "how are you" }] },
    ],
    systemInstruction: { parts: [{ text: "be brief" }] },
    generationConfig: { temperature: 0.3, responseMimeType: "application/json", responseJsonSchema: schema },
  });
});

describe("errors", () => {
  test("a prompt Gemini blocks outright: provider_rejected, with the block reason", async () => {
    fake.script({ path: PATH, body: { promptFeedback: { blockReason: "PROHIBITED_CONTENT" }, usageMetadata: { promptTokenCount: 3 } } });
    const e = await failure(execute({ model: MODEL, prompt: "x" }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("PROHIBITED_CONTENT");
  });

  test("neither prompt, messages nor contents: invalid_input, nothing sent", async () => {
    const e = await failure(execute({ model: MODEL }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a 400: invalid_input, in Gemini's words", async () => {
    fake.script({ path: PATH, status: 400, body: { error: { code: 400, message: "* GenerateContentRequest.contents: contents is not specified", status: "INVALID_ARGUMENT" } } });
    const e = await failure(execute({ model: MODEL, prompt: "x" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("contents is not specified");
  });

  test("403: forbidden", async () => {
    fake.script({ path: PATH, status: 403, body: { error: { code: 403, message: "Method doesn't allow unregistered callers.", status: "PERMISSION_DENIED" } } });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("forbidden");
  });

  test("429: rate_limited, retryable, with Gemini's retry delay", async () => {
    const e = await failure(execute({ model: BUSY_MODEL, prompt: "x" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7 s");
  });

  test("503 overloaded: upstream_unavailable, retryable", async () => {
    fake.script({ path: PATH, status: 503, body: { error: { code: 503, message: "The model is overloaded. Please try again later.", status: "UNAVAILABLE" } } });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("an unknown model (404): not_found", async () => {
    expect((await failure(execute({ model: UNKNOWN_MODEL, prompt: "x" }, ctx()))).code).toBe("not_found");
  });

  test("a wrong key (Gemini's 400): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ model: MODEL, prompt: "x" }, ctx({ connections: conn({ apiKey: "wrong-key-1234" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("API key not valid");
    expect(e.message).not.toContain("wrong-key");
  });

  test("a 500: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 500, body: { error: { code: 500, message: "Internal error encountered.", status: "INTERNAL" } } });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = conn({ apiBase: "http://127.0.0.1:1/v1beta" });
    expect((await failure(execute({ model: MODEL, prompt: "x" }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});
