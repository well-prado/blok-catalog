// openai/chat@1 against the fake OpenAI API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_KEY, UNKNOWN_MODEL, startFakeOpenAI } from "../fake/server";
import contract from "../nodes/v1/openai/chat/chat.contract.json";
import execute from "../nodes/v1/openai/chat/chat";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const MODEL = "fake-model";
const conn = (over: Record<string, unknown> = {}) => ({ openai: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ask", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ask = (text: string) => [{ role: "user", content: text }];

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

test("sends one chat completion with the key in the header and answers text, finish reason and usage", async () => {
  const messages = [{ role: "system", content: "be brief" }, ...ask("hello there")];
  const out = await execute({ model: MODEL, messages, temperature: 0.2, maxTokens: 50 }, ctx({ connections: conn({ organization: "org-fake" }) }));
  expect(out).toEqual({ text: "echo: hello there", finishReason: "stop", stopReason: "stop", message: { role: "assistant", content: "echo: hello there" }, usage: { inputTokens: 4, outputTokens: 3, input: 4, output: 3 } });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: "/v1/chat/completions",
    body: { model: MODEL, messages, temperature: 0.2, max_completion_tokens: 50 },
  });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  expect(req.headers.get("openai-organization")).toBe("org-fake");
  expect(req.query.size).toBe(0);
});

test("with jsonSchema: asks for strict structured output and answers the parsed json", async () => {
  const jsonSchema = {
    type: "object",
    properties: { city: { type: "string" }, sunny: { type: "boolean" } },
    required: ["city", "sunny"],
    additionalProperties: false,
  };
  const out = await execute({ model: MODEL, messages: ask("weather?"), jsonSchema }, ctx());
  expect(out.json).toEqual({ city: "text", sunny: true });
  expect(JSON.parse(out.text)).toEqual(out.json);
  expect(out.finishReason).toBe("stop");
  fitsContract(out);
  const req = fake.requests[0]!;
  expect(req.body.response_format).toEqual({ type: "json_schema", json_schema: { name: "output", schema: jsonSchema, strict: true } });
  expect(req.headers.get("openai-organization")).toBeNull();
});

test("a reply cut by maxTokens is an answer with finishReason length, not an error", async () => {
  const out = await execute({ model: MODEL, messages: ask("one two three four"), maxTokens: 2 }, ctx());
  expect(out).toEqual({ text: "echo: one", finishReason: "length", stopReason: "length", message: { role: "assistant", content: "echo: one" }, usage: { inputTokens: 4, outputTokens: 2, input: 4, output: 2 } });
});

test("a cut structured reply answers the text and no json", async () => {
  const jsonSchema = { type: "object", properties: { a: { type: "string" }, b: { type: "string" } }, required: ["a", "b"], additionalProperties: false };
  const out = await execute({ model: MODEL, messages: ask("x"), jsonSchema, maxTokens: 2 }, ctx());
  expect(out.finishReason).toBe("length");
  expect(out).not.toHaveProperty("json");
  expect(out.text.length).toBeGreaterThan(0);
});

test("a model refusal is an answer: refusal set, text empty, no json", async () => {
  fake.script({
    path: "/v1/chat/completions",
    body: {
      id: "chatcmpl-x",
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: null, refusal: "I can't help with that." }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 6, total_tokens: 9 },
    },
  });
  const out = await execute({ model: MODEL, messages: ask("x"), jsonSchema: { type: "object" } }, ctx());
  expect(out).toEqual({ text: "", refusal: "I can't help with that.", finishReason: "stop", stopReason: "stop", message: { role: "assistant", content: "" }, usage: { inputTokens: 3, outputTokens: 6, input: 3, output: 6 } });
  fitsContract(out);
});

test("no apiKey in the connection: unauthorized, nothing sent", async () => {
  const e = await failure(execute({ model: MODEL, messages: ask("x") }, ctx({ connections: { openai: { apiBase: `${fake.url}/v1` } } })));
  expect(e.code).toBe("unauthorized");
  expect(fake.requests).toHaveLength(0);
});

test("llm/chat@1 names: system goes first as a system message, schema works as jsonSchema", async () => {
  const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
  const out = await execute({ model: MODEL, system: "be brief", messages: ask("hi"), schema }, ctx());
  expect(out.json).toEqual({ ok: true });
  expect(out.stopReason).toBe("stop");
  expect(fake.requests[0]!.body.messages).toEqual([{ role: "system", content: "be brief" }, ...ask("hi")]);
  expect(fake.requests[0]!.body.response_format.json_schema.schema).toEqual(schema);
});

describe("errors", () => {
  test("429: rate_limited, retryable, with OpenAI's retry-after", async () => {
    const e = await failure(execute({ model: BUSY_MODEL, messages: ask("x") }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7 s");
  });

  test("429 for an exhausted quota: quota_exceeded, since waiting does not help", async () => {
    fake.script({
      path: "/v1/chat/completions",
      status: 429,
      body: { error: { message: "You exceeded your current quota.", type: "insufficient_quota", param: null, code: "insufficient_quota" } },
    });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("quota_exceeded");
  });

  test("503 overloaded: upstream_unavailable, retryable", async () => {
    fake.script({
      path: "/v1/chat/completions",
      status: 503,
      body: { error: { message: "The model is overloaded.", type: "service_unavailable_error", param: null, code: "server_is_overloaded" } },
    });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a 400: invalid_input, in OpenAI's words", async () => {
    fake.script({
      path: "/v1/chat/completions",
      status: 400,
      body: { error: { message: "Your request was rejected by the safety system.", type: "invalid_request_error", param: null, code: "content_policy_violation" } },
    });
    const e = await failure(execute({ model: MODEL, messages: ask("x") }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("rejected by the safety system");
  });

  test("an unknown model (404): not_found", async () => {
    const e = await failure(execute({ model: UNKNOWN_MODEL, messages: ask("x") }, ctx()));
    expect(e).toMatchObject({ code: "not_found" });
    expect(e.message).toContain("does not exist");
  });

  test("a wrong key: unauthorized, and the message carries no part of it", async () => {
    const e = await failure(execute({ model: MODEL, messages: ask("x") }, ctx({ connections: conn({ apiKey: "wrong-key-1234" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("1234");
    expect(e.message).not.toContain("wro");
  });

  test("a 500: upstream_unavailable", async () => {
    fake.script({ path: "/v1/chat/completions", status: 500 });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/chat/completions", drop: true });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = conn({ apiBase: "http://127.0.0.1:1/v1" });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});

const WEATHER = { name: "get_weather", description: "Weather for a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } };

test("tools: the call comes back as toolCalls; message and a tool answer continue the turn", async () => {
  const first = await execute({ model: MODEL, messages: ask("weather?"), tools: [{ ...WEATHER, strict: true }] }, ctx());
  fitsContract(first);
  expect(first).toMatchObject({ text: "", finishReason: "tool_calls", stopReason: "tool_use" });
  const [call] = first.toolCalls!;
  expect(call).toMatchObject({ name: "get_weather", input: { city: "text" } });
  expect(fake.requests[0]!.body.tools).toEqual([{ type: "function", function: { name: "get_weather", description: "Weather for a city", parameters: WEATHER.inputSchema, strict: true } }]);
  expect(fake.requests[0]!.body.tool_choice).toBeUndefined();

  const messages = [...ask("weather?"), first.message, { role: "tool", toolCallId: call!.id, content: { tempC: 21 } }];
  const second = await execute({ model: MODEL, messages, tools: [WEATHER] }, ctx());
  expect(second).toMatchObject({ text: 'echo: {"tempC":21}', stopReason: "stop" });
  expect(second.toolCalls).toBeUndefined();
  expect(fake.requests[1]!.body.messages.slice(1)).toEqual([
    { role: "assistant", content: null, tool_calls: [{ id: call!.id, type: "function", function: { name: "get_weather", arguments: '{"city":"text"}' } }] },
    { role: "tool", tool_call_id: call!.id, content: '{"tempC":21}' },
  ]);
});

test("toolChoice goes as the API's; a failed tool says so; the API's own messages go through", async () => {
  const tools = [WEATHER];
  await execute({ model: MODEL, messages: ask("x"), tools, toolChoice: { name: "get_weather" } }, ctx());
  await execute({ model: MODEL, messages: ask("x"), tools, toolChoice: "none" }, ctx());
  expect(fake.requests.map((r) => r.body.tool_choice)).toEqual([{ type: "function", function: { name: "get_weather" } }, "none"]);
  const own = { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "get_weather", arguments: "{}" } }] };
  await execute({ model: MODEL, messages: [...ask("x"), own, { role: "tool", toolCallId: "a", content: "no such city", isError: true }] }, ctx());
  expect(fake.requests[2]!.body.messages.slice(1)).toEqual([own, { role: "tool", tool_call_id: "a", content: "Error: no such city" }]);
});

test("a call cut by maxTokens: finishReason length, the arguments as they came", async () => {
  const tool_calls = [{ id: "a", type: "function", function: { name: "get_weather", arguments: '{"city":"Li' } }];
  fake.script({ path: "/v1/chat/completions", body: { choices: [{ message: { role: "assistant", content: null, tool_calls }, finish_reason: "length" }] } });
  const out = await execute({ model: MODEL, messages: ask("x"), tools: [WEATHER] }, ctx());
  expect(out).toMatchObject({ stopReason: "length", toolCalls: [{ id: "a", input: { _raw: '{"city":"Li' } }] });
});
