// The xai nodes against the fake xAI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import chat from "../nodes/v1/xai/chat/chat";
import chatContract from "../nodes/v1/xai/chat/chat.contract.json";
import generateImage from "../nodes/v1/xai/generate-image/generate-image";
import generateImageContract from "../nodes/v1/xai/generate-image/generate-image.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-xai-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { xai: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("xai/chat@1", () => {
  const input = { model: "m1", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 };

  test("POST /chat/completions: what it sends and what it answers", async () => {
    const out = await chat(input as any, ctx());
    expect(out).toEqual({ text: "echo: hi", stopReason: "end_turn", message: { role: "assistant", content: "echo: hi" }, usage: { input: 4, output: 3 }, model: "m1" } as any);
    fits(out, chatContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/chat/completions");
    expect(req.body).toEqual({ model: "m1", messages: [ { role: "system", content: "be brief" }, { role: "user", content: "hi" } ], max_completion_tokens: 50 });
  });

  const tool = { name: "lookup", description: "Looks up", inputSchema: { type: "object", properties: { q: { type: "string" } } } };

  test("tools: a call out, its answer back in", async () => {
    const first = await chat({ ...input, tools: [tool], toolChoice: "required" } as any, ctx());
    expect(first).toMatchObject({ stopReason: "tool_use", toolCalls: [{ name: "lookup", input: { q: "x" } }] });
    expect(first.toolCalls![0]!.id).toStartWith("call_");
    fits(first, chatContract.output);
    expect(fake.requests[0]!.body.tool_choice).toBe("required");
    const messages = [...input.messages, first.message, { role: "tool", toolCallId: first.toolCalls![0]!.id, content: "found" }];
    expect((await chat({ ...input, tools: [tool], messages } as any, ctx())).text).toBe("tool said: found");
  });

  const schema = { type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false };
  test("schema: the reply parsed as json", async () => {
    expect((await chat({ ...input, schema } as any, ctx())).json).toEqual({ n: 1 });
    expect(fake.requests[0]!.body.response_format.json_schema.schema).toEqual(schema);
  });

  test("no answer in time: timeout", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(Object.assign(new Error("slow"), { name: "TimeoutError" }))) as any;
    try {
      expect((await failure(chat(input as any, ctx()), chatContract, conn)).code).toBe("timeout");
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("xai/generate-image@1", () => {
  const input = { model: "m2", prompt: "a red block" };

  test("POST /images/generations: what it sends and what it answers", async () => {
    const out = await generateImage(input as any, ctx());
    expect(out).toEqual({ images: [ { url: "https://imgen.x.ai/1.jpg" } ] } as any);
    fits(out, generateImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/images/generations");
    expect(req.body).toEqual({ model: "m2", prompt: "a red block", response_format: "url" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [chat, { model: "m1", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 }, chatContract, "/chat/completions"],
  [generateImage, { model: "m2", prompt: "a red block" }, generateImageContract, "/images/generations"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a wrong key, which comes as a 400: unauthorized", async () => {
    fake.script({ path, status: 400, body: { code: "invalid-argument", error: "Incorrect API key provided. You can obtain an API key from https://console.x.ai." }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { xai: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
