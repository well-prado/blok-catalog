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

// The thrown error: a declared code, retryable unless refused, never carrying the key.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(e.code !== "openai_refused");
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
  expect(out).toEqual({ text: "echo: hello there", finishReason: "stop", usage: { inputTokens: 4, outputTokens: 3 } });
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
  expect(out).toEqual({ text: "echo: one", finishReason: "length", usage: { inputTokens: 4, outputTokens: 2 } });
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
  expect(out).toEqual({ text: "", refusal: "I can't help with that.", finishReason: "stop", usage: { inputTokens: 3, outputTokens: 6 } });
  fitsContract(out);
});

test("no apiKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ model: MODEL, messages: ask("x") }, ctx({ connections: { openai: { apiBase: `${fake.url}/v1` } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("429: openai_rate_limited, retryable, with OpenAI's retry-after", async () => {
    const e = await failure(execute({ model: BUSY_MODEL, messages: ask("x") }, ctx()));
    expect(e.code).toBe("openai_rate_limited");
    expect(e.message).toContain("retry after 7 s");
  });

  test("429 for an exhausted quota: openai_refused, since waiting does not help", async () => {
    fake.script({
      path: "/v1/chat/completions",
      status: 429,
      body: { error: { message: "You exceeded your current quota.", type: "insufficient_quota", param: null, code: "insufficient_quota" } },
    });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("openai_refused");
  });

  test("503: openai_overloaded, retryable", async () => {
    fake.script({
      path: "/v1/chat/completions",
      status: 503,
      body: { error: { message: "The model is overloaded.", type: "service_unavailable_error", param: null, code: "server_is_overloaded" } },
    });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("openai_overloaded");
  });

  test("a 400: openai_refused, in OpenAI's words", async () => {
    fake.script({
      path: "/v1/chat/completions",
      status: 400,
      body: { error: { message: "Your request was rejected by the safety system.", type: "invalid_request_error", param: null, code: "content_policy_violation" } },
    });
    const e = await failure(execute({ model: MODEL, messages: ask("x") }, ctx()));
    expect(e.code).toBe("openai_refused");
    expect(e.message).toContain("rejected by the safety system");
  });

  test("an unknown model: openai_refused", async () => {
    const e = await failure(execute({ model: UNKNOWN_MODEL, messages: ask("x") }, ctx()));
    expect(e).toMatchObject({ code: "openai_refused" });
    expect(e.message).toContain("does not exist");
  });

  test("a wrong key: openai_refused, and the message carries no part of it", async () => {
    const e = await failure(execute({ model: MODEL, messages: ask("x") }, ctx({ connections: conn({ apiKey: "wrong-key-1234" }) })));
    expect(e.code).toBe("openai_refused");
    expect(e.message).not.toContain("1234");
    expect(e.message).not.toContain("wro");
  });

  test("a 500: openai_unreachable", async () => {
    fake.script({ path: "/v1/chat/completions", status: 500 });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("openai_unreachable");
  });

  test("a dropped connection: openai_unreachable", async () => {
    fake.script({ path: "/v1/chat/completions", drop: true });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx()))).code).toBe("openai_unreachable");
  });

  test("nothing listening: openai_unreachable", async () => {
    const down = conn({ apiBase: "http://127.0.0.1:1/v1" });
    expect((await failure(execute({ model: MODEL, messages: ask("x") }, ctx({ connections: down })))).code).toBe("openai_unreachable");
  });
});
