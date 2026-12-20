// anthropic/message@1 against the fake Messages API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { API_VERSION, BUSY_MODEL, FAKE_KEY, UNKNOWN_MODEL, startFakeAnthropic } from "../fake/server";
import contract from "../nodes/v1/anthropic/message/message.contract.json";
import execute from "../nodes/v1/anthropic/message/message";

const fake = startFakeAnthropic();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const MODEL = "claude-opus-5-5";
const conn = (over: Record<string, unknown> = {}) => ({ anthropic: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ask", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ask = (text: string, maxTokens = 100) => ({ model: MODEL, maxTokens, messages: [{ role: "user" as const, content: text }] });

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

test("sends one message with the key and API version headers and answers the text, stop reason and usage", async () => {
  const out = await execute({ ...ask("hello there"), system: "be brief" }, ctx());
  expect(out).toEqual({ text: "echo: hello there", stopReason: "end_turn", usage: { inputTokens: 4, outputTokens: 3, input: 4, output: 3 } });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: "/v1/messages",
    body: { model: MODEL, max_tokens: 100, system: "be brief", messages: [{ role: "user", content: "hello there" }] },
  });
  expect(req.headers.get("x-api-key")).toBe(FAKE_KEY);
  expect(req.headers.get("anthropic-version")).toBe(API_VERSION);
});

test("answers only the text blocks, joined, and counts cached input tokens as input", async () => {
  fake.script({
    path: "/v1/messages",
    body: {
      type: "message",
      role: "assistant",
      content: [
        { type: "thinking", thinking: "", signature: "s" },
        { type: "text", text: "one " },
        { type: "text", text: "two" },
      ],
      stop_reason: "end_turn",
      usage: { input_tokens: 5, output_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 20 },
    },
  });
  expect(await execute(ask("x"), ctx())).toEqual({ text: "one two", stopReason: "end_turn", usage: { inputTokens: 35, outputTokens: 2, input: 35, output: 2 } });
});

test("a reply cut by maxTokens is an answer with stopReason max_tokens, not an error", async () => {
  const out = await execute(ask("one two three four", 2), ctx());
  expect(out).toEqual({ text: "echo: one", stopReason: "max_tokens", usage: { inputTokens: 4, outputTokens: 2, input: 4, output: 2 } });
});

test("a declined request is an answer with stopReason refusal", async () => {
  fake.script({
    path: "/v1/messages",
    body: {
      type: "message",
      role: "assistant",
      content: [],
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber", explanation: null },
      usage: { input_tokens: 3, output_tokens: 0 },
    },
  });
  const out = await execute(ask("x"), ctx());
  expect(out).toEqual({ text: "", stopReason: "refusal", usage: { inputTokens: 3, outputTokens: 0, input: 3, output: 0 } });
  fitsContract(out);
});

test("no apiKey in the connection: unauthorized, nothing sent", async () => {
  const e = await failure(execute(ask("x"), ctx({ connections: { anthropic: { apiBase: fake.url } } })));
  expect(e.code).toBe("unauthorized");
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("429: rate_limited, retryable, with the retry-after header", async () => {
    const e = await failure(execute({ ...ask("x"), model: BUSY_MODEL }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7 s");
  });

  test("429 for the monthly spend limit: quota_exceeded, since waiting does not help", async () => {
    fake.script({
      path: "/v1/messages",
      status: 429,
      body: {
        type: "error",
        error: { type: "rate_limit_error", message: "Spend limit reached.", details: { error_code: "enforced_spend_limit_reached" } },
      },
    });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("quota_exceeded");
  });

  test("529 overloaded: upstream_unavailable, retryable", async () => {
    fake.script({ path: "/v1/messages", status: 529, body: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("upstream_unavailable");
  });

  test("a 400: invalid_input, in the API's words", async () => {
    fake.script({
      path: "/v1/messages",
      status: 400,
      body: { type: "error", error: { type: "invalid_request_error", message: "prompt is too long: 1200000 tokens > 1000000 maximum" } },
    });
    const e = await failure(execute(ask("x"), ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("prompt is too long");
  });

  test("an unknown model (404): not_found", async () => {
    expect((await failure(execute({ ...ask("x"), model: UNKNOWN_MODEL }, ctx()))).code).toBe("not_found");
  });

  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute(ask("x"), ctx({ connections: conn({ apiKey: "wrong-key-1234" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-key");
  });

  test("a 500: upstream_unavailable", async () => {
    fake.script({ path: "/v1/messages", status: 500, body: { type: "error", error: { type: "api_error", message: "Internal server error" } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/messages", drop: true });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = conn({ apiBase: "http://127.0.0.1:1" });
    expect((await failure(execute(ask("x"), ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });

  test("402 billing: quota_exceeded", async () => {
    fake.script({ path: "/v1/messages", status: 402, body: { type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("quota_exceeded");
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/v1/messages", status: 403, body: { type: "error", error: { type: "permission_error", message: "Your API key does not have permission to use the specified resource." } } });
    expect((await failure(execute(ask("x"), ctx()))).code).toBe("forbidden");
  });
});
