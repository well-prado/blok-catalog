// openrouter/chat@1 against the fake OpenRouter API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, FLAGGED_WORD, startFakeOpenRouter } from "../fake/server";
import contract from "../nodes/v1/openrouter/chat/chat.contract.json";
import execute from "../nodes/v1/openrouter/chat/chat";

const fake = startFakeOpenRouter();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ openrouter: { apiKey: FAKE_KEY, apiBase: `${fake.url}/api/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ask", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ask = (text: string, over: Record<string, unknown> = {}) => ({ model: "anthropic/claude-opus-5-5", messages: [{ role: "user" as const, content: text }], ...over }) as any;

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("sends the model, a Bearer key and the attribution headers, and answers text, model and usage", async () => {
  const out = await execute(ask("hello there", { system: "be brief", maxTokens: 50 }), ctx({ connections: conn({ referer: "https://app.example", title: "My App" }) }));
  expect(out).toEqual({
    text: "echo: hello there",
    stopReason: "end_turn",
    model: "anthropic/claude-opus-5-5",
    message: { role: "assistant", content: "echo: hello there" },
    usage: { input: 4, output: 3 },
  });
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  const req = fake.requests[0]!;
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  expect(req.headers.get("http-referer")).toBe("https://app.example");
  expect(req.headers.get("x-title")).toBe("My App");
  expect(req.body).toEqual({
    model: "anthropic/claude-opus-5-5",
    messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hello there" }],
    max_completion_tokens: 50,
  });
});

test("no attribution headers when the connection has none", async () => {
  await execute(ask("hi"), ctx());
  expect(fake.requests[0]!.headers.get("http-referer")).toBeNull();
  expect(fake.requests[0]!.headers.get("x-title")).toBeNull();
});

test("models: the fallback list goes along, and model says which one answered", async () => {
  const out = await execute(ask("hi", { model: "fake/down", models: ["meta-llama/llama-5"] }), ctx());
  expect(fake.requests[0]!.body.models).toEqual(["meta-llama/llama-5"]);
  expect(out.model).toBe("meta-llama/llama-5");
});

test("tools round trip: toolCalls out, the tool's answer back in", async () => {
  const tool = { name: "lookup", inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] } };
  const first = await execute(ask("find it", { tools: [tool], toolChoice: "required" }), ctx());
  expect(first.stopReason).toBe("tool_use");
  expect(first.toolCalls).toEqual([{ id: expect.any(String), name: "lookup", input: { q: "text" } }]);
  expect(fake.requests[0]!.body.tool_choice).toBe("required");
  const id = first.toolCalls![0]!.id;
  const second = await execute(
    { model: "x/y", tools: [tool], messages: [{ role: "user", content: "find it" }, first.message, { role: "tool", toolCallId: id, content: "found" }] } as any,
    ctx(),
  );
  expect(second).toMatchObject({ text: "tool said: found", stopReason: "end_turn" });
});

test("schema: parsed json", async () => {
  const schema = { type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false };
  const out = await execute(ask("count", { schema }), ctx());
  expect(out.json).toEqual({ n: 1 });
  expect(fake.requests[0]!.body.response_format.json_schema).toEqual({ name: "output", schema, strict: true });
});

describe("errors", () => {
  test("402 out of credits: quota_exceeded", async () => {
    expect((await failure(execute(ask("hi", { model: "fake/broke" }), ctx()))).code).toBe("quota_exceeded");
  });
  test("403 moderation: provider_rejected, in OpenRouter's words", async () => {
    const e = await failure(execute(ask(`about ${FLAGGED_WORD}`), ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("flagged");
  });
  test("429: rate_limited with retry-after", async () => {
    const e = await failure(execute(ask("hi", { model: "fake/busy" }), ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7");
  });
  test("400 an unknown model: invalid_input", async () => {
    expect((await failure(execute(ask("hi", { model: "no/such-model" }), ctx()))).code).toBe("invalid_input");
  });
  test("401: unauthorized", async () => {
    expect((await failure(execute(ask("hi"), ctx({ connections: conn({ apiKey: "nope" }) })))).code).toBe("unauthorized");
  });
  test("a 200 that carries a provider error: upstream_unavailable", async () => {
    expect((await failure(execute(ask("hi", { model: "fake/late" }), ctx()))).code).toBe("upstream_unavailable");
  });
  test("408: timeout", async () => {
    fake.script({ path: "/api/v1/chat/completions", status: 408, body: { error: { code: 408, message: "Request timed out" } } });
    expect((await failure(execute(ask("hi"), ctx()))).code).toBe("timeout");
  });
  test("no answer in timeoutMs: timeout", async () => {
    expect((await failure(execute(ask("hi", { model: "fake/slow", timeoutMs: 200 }), ctx()))).code).toBe("timeout");
  });
  test("503 no provider available: upstream_unavailable", async () => {
    fake.script({ path: "/api/v1/chat/completions", status: 503, body: { error: { code: 503, message: "No available providers" } } });
    expect((await failure(execute(ask("hi"), ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/api/v1/chat/completions", drop: true });
    expect((await failure(execute(ask("hi"), ctx()))).code).toBe("upstream_unavailable");
  });
  test("no apiKey: a configuration error, nothing sent", async () => {
    const e: any = await execute(ask("hi"), ctx({ connections: { openrouter: {} } })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
