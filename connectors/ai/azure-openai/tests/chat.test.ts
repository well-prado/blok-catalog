// azure-openai/chat@1 against the fake Azure OpenAI resource: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY_DEPLOYMENT, FAKE_KEY, FILTERED_WORD, SLOW_DEPLOYMENT, UNKNOWN_DEPLOYMENT, startFakeAzure } from "../fake/server";
import contract from "../nodes/v1/azure-openai/chat/chat.contract.json";
import execute from "../nodes/v1/azure-openai/chat/chat";

const fake = startFakeAzure();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ "azure-openai": { endpoint: fake.url, apiKey: FAKE_KEY, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ask", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ask = (text: string, over: Record<string, unknown> = {}) => ({ model: "gpt-chat", messages: [{ role: "user" as const, content: text }], ...over });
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

test("calls the deployment with api-key and api-version, and answers text, stop reason and usage", async () => {
  const out = await execute({ ...ask("hello there"), system: "be brief", maxTokens: 50, temperature: 0.2 } as any, ctx());
  expect(out).toEqual({
    text: "echo: hello there",
    stopReason: "end_turn",
    message: { role: "assistant", content: "echo: hello there" },
    usage: { input: 4, output: 3 },
  });
  fitsContract(out);
  const req = fake.requests[0]!;
  expect(req.path).toBe("/openai/deployments/gpt-chat/chat/completions");
  expect(req.query.get("api-version")).toBe("2025-04-01-preview");
  expect(req.headers.get("api-key")).toBe(FAKE_KEY);
  expect(req.body).toEqual({
    messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hello there" }],
    max_completion_tokens: 50,
    temperature: 0.2,
  });
});

test("deployment and apiVersion: the input's win over model and the connection's", async () => {
  await execute(ask("hi", { deployment: "prod-gpt", apiVersion: "2024-10-21" }) as any, ctx({ connections: conn({ apiVersion: "2024-06-01" }) }));
  expect(fake.requests[0]!.path).toBe("/openai/deployments/prod-gpt/chat/completions");
  expect(fake.requests[0]!.query.get("api-version")).toBe("2024-10-21");
  await execute(ask("hi") as any, ctx({ connections: conn({ apiVersion: "2024-06-01" }) }));
  expect(fake.requests[1]!.query.get("api-version")).toBe("2024-06-01");
});

test("tools: a tool call comes back as toolCalls, and the tool's answer goes back as a tool message", async () => {
  const first = await execute(ask("weather in Lisbon?", { tools: [{ ...weather, strict: true }], toolChoice: { name: "get_weather" } }) as any, ctx());
  expect(first.stopReason).toBe("tool_use");
  const id = first.toolCalls![0]!.id;
  expect(first.toolCalls).toEqual([{ id: expect.stringMatching(/^call_fake/), name: "get_weather", input: { city: "text" } }]);
  expect(fake.requests[0]!.body.tools).toEqual([
    { type: "function", function: { name: "get_weather", description: "Weather for a city", parameters: weather.inputSchema, strict: true } },
  ]);
  expect(fake.requests[0]!.body.tool_choice).toEqual({ type: "function", function: { name: "get_weather" } });
  fitsContract(first);

  const second = await execute(
    {
      model: "gpt-chat",
      tools: [weather],
      messages: [
        { role: "user", content: "weather in Lisbon?" },
        first.message,
        { role: "tool", toolCallId: id, content: { tempC: 21 } },
      ],
    } as any,
    ctx(),
  );
  expect(second).toMatchObject({ text: 'tool said: {"tempC":21}', stopReason: "end_turn" });
  expect(fake.requests[1]!.body.messages.slice(1)).toEqual([
    { role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: "get_weather", arguments: '{"city":"text"}' } }] },
    { role: "tool", tool_call_id: id, content: '{"tempC":21}' },
  ]);
});

test("schema: a strict json_schema response_format, answered parsed as json", async () => {
  const schema = { type: "object", properties: { mood: { type: "string", enum: ["happy", "sad"] } }, required: ["mood"], additionalProperties: false };
  const out = await execute(ask("I won!", { schema, schemaName: "mood" }) as any, ctx());
  expect(out.json).toEqual({ mood: "happy" });
  expect(fake.requests[0]!.body.response_format).toEqual({ type: "json_schema", json_schema: { name: "mood", schema, strict: true } });
});

test("a reply cut by maxTokens is an answer: stopReason max_tokens", async () => {
  const out = await execute(ask("one two three four", { maxTokens: 2 }) as any, ctx());
  expect(out).toMatchObject({ text: "echo: one", stopReason: "max_tokens" });
});

test("a content-filtered reply (finish_reason content_filter) is an answer: stopReason refusal", async () => {
  fake.script({ path: "/openai/deployments/*/chat/completions", body: { choices: [{ message: { role: "assistant", content: "" }, finish_reason: "content_filter" }], usage: { prompt_tokens: 3, completion_tokens: 0 } } });
  expect((await execute(ask("hi") as any, ctx())).stopReason).toBe("refusal");
});

describe("errors", () => {
  test("a prompt the content filter blocks: provider_rejected, in Azure's words", async () => {
    const e = await failure(execute(ask(`tell me about ${FILTERED_WORD}`) as any, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("content management policy");
  });
  test("a wrong key: unauthorized, without the key", async () => {
    const e = await failure(execute(ask("hi") as any, ctx({ connections: conn({ apiKey: "wrong-key-123" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-key-123");
  });
  test("an unknown deployment: not_found", async () => {
    expect((await failure(execute(ask("hi", { model: UNKNOWN_DEPLOYMENT }) as any, ctx()))).code).toBe("not_found");
  });
  test("429: rate_limited, with retry-after", async () => {
    const e = await failure(execute(ask("hi", { model: BUSY_DEPLOYMENT }) as any, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7");
  });
  test("429 insufficient_quota: quota_exceeded", async () => {
    fake.script({ path: "/openai/deployments/*/chat/completions", status: 429, body: { error: { code: "insufficient_quota", message: "You exceeded your current quota." } } });
    expect((await failure(execute(ask("hi") as any, ctx()))).code).toBe("quota_exceeded");
  });
  test("403: forbidden", async () => {
    fake.script({ path: "/openai/deployments/*/chat/completions", status: 403, body: { error: { code: "403", message: "Public access is disabled." } } });
    expect((await failure(execute(ask("hi") as any, ctx()))).code).toBe("forbidden");
  });
  test("400: invalid_input", async () => {
    fake.script({ path: "/openai/deployments/*/chat/completions", status: 400, body: { error: { code: "BadRequest", message: "Unsupported parameter: 'temperature'." } } });
    const e = await failure(execute(ask("hi") as any, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "HTTP 400 BadRequest: Unsupported parameter: 'temperature'." });
  });
  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/openai/deployments/*/chat/completions", status: 503 });
    expect((await failure(execute(ask("hi") as any, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/openai/deployments/*/chat/completions", drop: true });
    expect((await failure(execute(ask("hi") as any, ctx()))).code).toBe("upstream_unavailable");
  });
  test("no answer in timeoutMs: timeout", async () => {
    expect((await failure(execute(ask("hi", { model: SLOW_DEPLOYMENT, timeoutMs: 200 }) as any, ctx()))).code).toBe("timeout");
  });
  test("no endpoint or key in the connection: a configuration error, nothing sent", async () => {
    const e: any = await execute(ask("hi") as any, ctx({ connections: { "azure-openai": { apiKey: FAKE_KEY } } })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
