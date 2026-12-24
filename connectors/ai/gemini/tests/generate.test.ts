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
  expect(out).toEqual({ text: "echo: hello there", finishReason: "STOP", stopReason: "STOP", message: { role: "assistant", content: [{ text: "echo: hello there" }] }, usage: { inputTokens: 4, outputTokens: 3, input: 4, output: 3 } });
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
  expect(out).toEqual({ text: "echo: one", finishReason: "MAX_TOKENS", stopReason: "MAX_TOKENS", message: { role: "assistant", content: [{ text: "echo: one" }] }, usage: { inputTokens: 4, outputTokens: 2, input: 4, output: 2 } });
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
  expect(await execute({ model: MODEL, prompt: "x" }, ctx())).toEqual({ text: "answer", finishReason: "STOP", stopReason: "STOP", message: expect.anything(), usage: { inputTokens: 3, outputTokens: 41, input: 3, output: 41 } });
});

test("a reply stopped for safety is an answer with that finish reason", async () => {
  fake.script({
    path: PATH,
    body: { candidates: [{ finishReason: "SAFETY", index: 0 }], usageMetadata: { promptTokenCount: 3, totalTokenCount: 3 } },
  });
  expect(await execute({ model: MODEL, prompt: "x" }, ctx())).toEqual({ text: "", finishReason: "SAFETY", stopReason: "SAFETY", message: expect.anything(), usage: { inputTokens: 3, outputTokens: 0, input: 3, output: 0 } });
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

const WEATHER = { name: "get_weather", description: "Weather for a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } };

test("tools: two calls come back as toolCalls; message, with its signature, and the answers continue the turn", async () => {
  const other = { name: "get_time", inputSchema: { type: "object", properties: {} } };
  const first = await execute({ model: MODEL, messages: [{ role: "user", content: "weather?" }], tools: [WEATHER, other] }, ctx());
  fitsContract(first);
  expect(first).toMatchObject({ text: "", stopReason: "tool_use", toolCalls: [{ id: "fc_0", name: "get_weather", input: { city: "text" } }, { id: "fc_1", name: "get_time" }] });
  expect(fake.requests[0]!.body.tools).toEqual([{ functionDeclarations: [{ name: "get_weather", description: "Weather for a city", parametersJsonSchema: WEATHER.inputSchema }, { name: "get_time", parametersJsonSchema: other.inputSchema }] }]);
  expect(fake.requests[0]!.body.toolConfig).toBeUndefined();

  const answers = [{ role: "tool", toolCallId: "fc_0", content: { tempC: 21 } }, { role: "tool", toolCallId: "fc_1", content: "no clock", isError: true }];
  const second = await execute({ model: MODEL, messages: [{ role: "user", content: "weather?" }, first.message, ...answers], tools: [WEATHER] }, ctx());
  expect(second.text).toBe('tools said: [{"output":{"tempC":21}},{"error":"no clock"}]');
  expect(second.toolCalls).toBeUndefined();
  const { contents } = fake.requests[1]!.body;
  expect(contents[1]).toEqual({ role: "model", parts: first.message.content });
  expect(contents[2]).toEqual({ role: "user", parts: [{ functionResponse: { id: "fc_0", name: "get_weather", response: { output: { tempC: 21 } } } }, { functionResponse: { id: "fc_1", name: "get_time", response: { error: "no clock" } } }] });
});

test("the portable form: a call another model made goes with Google's word for no signature", async () => {
  const messages = [{ role: "user", content: "x" }, { role: "assistant", content: "Looking.", toolCalls: [{ id: "a", name: "get_weather", input: { city: "X" } }] }, { role: "tool", toolCallId: "a", content: "sun" }];
  await execute({ model: MODEL, messages }, ctx());
  expect(fake.requests[0]!.body.contents[1]).toEqual({
    role: "model", parts: [{ text: "Looking." }, { functionCall: { id: "a", name: "get_weather", args: { city: "X" } }, thoughtSignature: "skip_thought_signature_validator" }],
  });
});

test("a call Gemini gave no id: its answer still finds its tool", async () => {
  fake.script({ path: PATH, body: { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "get_weather", args: {} } }] }, finishReason: "STOP" }] } });
  const first = await execute({ model: MODEL, messages: [{ role: "user", content: "x" }], tools: [WEATHER] }, ctx());
  await execute({ model: MODEL, messages: [{ role: "tool", toolCallId: first.toolCalls![0]!.id, content: "sun" }] }, ctx());
  expect(fake.requests[1]!.body.contents[0].parts).toEqual([{ functionResponse: { name: "get_weather", response: { output: "sun" } } }]);
});

test("toolChoice and strict: the API's modes; an answer to a call nobody made: invalid_input", async () => {
  const tools = [WEATHER];
  await execute({ model: MODEL, messages: [{ role: "user", content: "x" }], tools, toolChoice: { name: "get_weather" } }, ctx());
  await execute({ model: MODEL, messages: [{ role: "user", content: "x" }], tools, toolChoice: "none" }, ctx());
  await execute({ model: MODEL, messages: [{ role: "user", content: "x" }], tools: [{ ...WEATHER, strict: true }] }, ctx());
  expect(fake.requests.map((r) => r.body.toolConfig.functionCallingConfig)).toEqual([{ mode: "ANY", allowedFunctionNames: ["get_weather"] }, { mode: "NONE" }, { mode: "VALIDATED" }]);
  const e: any = await execute({ model: MODEL, messages: [{ role: "tool", toolCallId: "zz", content: "x" }] }, ctx()).catch((e) => e);
  expect(e.code).toBe("invalid_input");
});
