// anthropic/message@2 against the fake Messages API (fake/server-v2.ts): one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { API_VERSION, FAKE_KEY, startFakeAnthropicV2 } from "../fake/server-v2";
import contract from "../nodes/v2/anthropic/message/message.contract.json";
import execute from "../nodes/v2/anthropic/message/message";

const fake = startFakeAnthropicV2();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const MODEL = "claude-opus-5-5";
const conn = (over: Record<string, unknown> = {}) => ({ anthropic: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ask", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ask = (text: string, over: Record<string, unknown> = {}) => ({ model: MODEL, maxTokens: 100, messages: [{ role: "user" as const, content: text }], ...over }) as any;
const weather = { name: "get_weather", description: "Weather for a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

function fitsContract(out: Record<string, unknown>) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("sends the key and anthropic-version 2023-06-01, the model and maxTokens as given, and answers the family's shape", async () => {
  const out = await execute(ask("hello there", { system: "be brief", temperature: 0.3, stopSequences: ["END"] }), ctx());
  expect(out).toMatchObject({ text: "echo: hello there", stopReason: "end_turn", usage: { input: 4, output: 3, cacheRead: 0, cacheWrite: 0 } });
  expect(out.message.content[0]).toMatchObject({ type: "thinking" });
  expect(out.toolCalls).toBeUndefined();
  fitsContract(out);
  const req = fake.requests[0]!;
  expect(req.path).toBe("/v1/messages");
  expect(req.headers.get("x-api-key")).toBe(FAKE_KEY);
  expect(req.headers.get("anthropic-version")).toBe(API_VERSION);
  expect(req.body).toEqual({
    model: MODEL,
    max_tokens: 100,
    system: "be brief",
    messages: [{ role: "user", content: "hello there" }],
    temperature: 0.3,
    stop_sequences: ["END"],
  });
});

test("tool use: tool_use blocks come back as toolCalls; message plus a tool answer continue the turn", async () => {
  const first = await execute(ask("weather in Lisbon?", { tools: [{ ...weather, strict: true }] }), ctx());
  expect(first.stopReason).toBe("tool_use");
  expect(first.toolCalls).toEqual([{ id: expect.stringMatching(/^toolu_/), name: "get_weather", input: { city: "text" } }]);
  expect(fake.requests[0]!.body.tools).toEqual([{ name: "get_weather", description: "Weather for a city", input_schema: weather.inputSchema, strict: true }]);
  fitsContract(first);

  const id = first.toolCalls![0]!.id;
  const second = await execute(
    {
      model: MODEL,
      maxTokens: 100,
      tools: [weather],
      messages: [{ role: "user", content: "weather in Lisbon?" }, first.message, { role: "tool", toolCallId: id, content: { tempC: 21 } }],
    } as any,
    ctx(),
  );
  expect(second).toMatchObject({ text: 'tool said: {"tempC":21}', stopReason: "end_turn" });
  // the assistant turn goes back as the API gave it (thinking block kept), the answer as a tool_result
  expect(fake.requests[1]!.body.messages[1]).toEqual(first.message);
  expect(fake.requests[1]!.body.messages[2]).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content: '{"tempC":21}' }] });
});

test("the portable form works too: an assistant turn with toolCalls, several tool answers in one user turn", async () => {
  await execute(
    {
      model: MODEL,
      maxTokens: 100,
      tools: [weather],
      messages: [
        { role: "user", content: "two cities" },
        { role: "assistant", content: "Checking both.", toolCalls: [{ id: "a", name: "get_weather", input: { city: "X" } }, { id: "b", name: "get_weather", input: { city: "Y" } }] },
        { role: "tool", toolCallId: "a", content: "sun" },
        { role: "tool", toolCallId: "b", content: "rain", isError: true },
      ],
    } as any,
    ctx(),
  );
  expect(fake.requests[0]!.body.messages.slice(1)).toEqual([
    {
      role: "assistant",
      content: [
        { type: "text", text: "Checking both." },
        { type: "tool_use", id: "a", name: "get_weather", input: { city: "X" } },
        { type: "tool_use", id: "b", name: "get_weather", input: { city: "Y" } },
      ],
    },
    {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "sun" },
        { type: "tool_result", tool_use_id: "b", content: "rain", is_error: true },
      ],
    },
  ]);
});

test("toolChoice maps to the API's: required is any, {name} is tool, none is none", async () => {
  await execute(ask("x", { tools: [weather], toolChoice: "required" }), ctx());
  await execute(ask("x", { tools: [weather], toolChoice: { name: "get_weather" } }), ctx());
  await execute(ask("x", { tools: [weather], toolChoice: "none" }), ctx());
  expect(fake.requests.map((r) => r.body.tool_choice)).toEqual([{ type: "any" }, { type: "tool", name: "get_weather" }, { type: "none" }]);
});

test("schema: output_config.format json_schema (no forced tool), answered parsed as json", async () => {
  const schema = { type: "object", properties: { mood: { type: "string", enum: ["happy", "sad"] } }, required: ["mood"], additionalProperties: false };
  const out = await execute(ask("I won!", { schema, effort: "low" }), ctx());
  expect(out).toMatchObject({ json: { mood: "happy" }, text: '{"mood":"happy"}', stopReason: "end_turn" });
  expect(fake.requests[0]!.body.output_config).toEqual({ effort: "low", format: { type: "json_schema", schema } });
  expect(fake.requests[0]!.body.tool_choice).toBeUndefined();
  expect(fake.requests[0]!.body.tools).toBeUndefined();
});

test("cacheSystem: the system prompt goes as a cache_control ephemeral block; usage shows the write, then the read", async () => {
  const system = "a long stable system prompt about the product";
  const first = await execute(ask("hi", { system, cacheSystem: true }), ctx());
  expect(fake.requests[0]!.body.system).toEqual([{ type: "text", text: system, cache_control: { type: "ephemeral" } }]);
  expect(first.usage).toEqual({ input: 9, output: 2, cacheRead: 0, cacheWrite: 8 });
  const second = await execute(ask("hi", { system, cacheSystem: true }), ctx());
  expect(second.usage).toEqual({ input: 9, output: 2, cacheRead: 8, cacheWrite: 0 });
});

test("a reply cut by maxTokens is an answer: stopReason max_tokens", async () => {
  expect(await execute(ask("one two three", { maxTokens: 2 }), ctx())).toMatchObject({ text: "echo: one", stopReason: "max_tokens" });
});

test("a refusal is an answer: stopReason refusal and its category", async () => {
  const out = await execute(ask("x", { model: "fake-refuse" }), ctx());
  expect(out).toMatchObject({ text: "", stopReason: "refusal", refusalCategory: "cyber" });
  fitsContract(out);
});

describe("errors", () => {
  test("a model without forced tool use refuses required: invalid_input, in the API's words", async () => {
    const e = await failure(execute(ask("x", { model: "fake-no-forced", tools: [weather], toolChoice: "required" }), ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain('tool_choice: type "tool" and "any" are not supported');
  });
  test("a tool message without toolCallId: invalid_input, nothing sent", async () => {
    const e = await failure(execute({ model: MODEL, maxTokens: 10, messages: [{ role: "user", content: "x" }, { role: "tool", content: "y" }] } as any, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("a wrong key: unauthorized", async () => {
    expect((await failure(execute(ask("x"), ctx({ connections: conn({ apiKey: "nope" }) })))).code).toBe("unauthorized");
  });
  test("403: forbidden", async () => {
    fake.script({ path: "/v1/messages", status: 403, body: { type: "error", error: { type: "permission_error", message: "Your API key does not have permission to use the specified resource." } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("forbidden");
  });
  test("an unknown model: not_found", async () => {
    expect((await failure(execute(ask("x", { model: "no-such-model" }), ctx()))).code).toBe("not_found");
  });
  test("429: rate_limited, with retry-after", async () => {
    const e = await failure(execute(ask("x", { model: "fake-busy" }), ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7");
  });
  test("429 for the monthly spend limit: quota_exceeded", async () => {
    fake.script({ path: "/v1/messages", status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "You have reached your specified API usage limits.", details: { error_code: "enforced_spend_limit_reached" } } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("quota_exceeded");
  });
  test("402 billing: quota_exceeded", async () => {
    fake.script({ path: "/v1/messages", status: 402, body: { type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("quota_exceeded");
  });
  test("529 overloaded: upstream_unavailable", async () => {
    fake.script({ path: "/v1/messages", status: 529, body: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/messages", drop: true });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("upstream_unavailable");
  });
  test("no answer within timeoutMs: timeout", async () => {
    expect((await failure(execute(ask("x", { model: "fake-slow", timeoutMs: 200 }), ctx()))).code).toBe("timeout");
  });
  test("no apiKey: a configuration error, nothing sent", async () => {
    const e: any = await execute(ask("x"), ctx({ connections: { anthropic: {} } })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
