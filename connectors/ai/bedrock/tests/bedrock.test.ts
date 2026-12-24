// The bedrock nodes against the fake Amazon Bedrock: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import chat from "../nodes/v1/bedrock/chat/chat";
import chatContract from "../nodes/v1/bedrock/chat/chat.contract.json";
import invokeModel from "../nodes/v1/bedrock/invoke-model/invoke-model";
import invokeModelContract from "../nodes/v1/bedrock/invoke-model/invoke-model.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", apiKey: "fake-bedrock-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { bedrock: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("bedrock/chat@1", () => {
  const input = { model: "us.amazon.nova-lite-v1:0", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 };

  test("POST /model/us.amazon.nova-lite-v1%3A0/converse: what it sends and what it answers", async () => {
    const out = await chat(input as any, ctx({ connections: { bedrock: { ...conn, ...{ apiKey: "fake-bedrock-apikey" }, apiBase: fake.url } } }));
    expect(out).toEqual({ text: "echo: hi", stopReason: "end_turn", message: { role: "assistant", content: "echo: hi" }, usage: { input: 4, output: 3 } } as any);
    fits(out, chatContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/model/us.amazon.nova-lite-v1%3A0/converse");
    expect(req.body).toEqual({ messages: [ { role: "user", content: [ { text: "hi" } ] } ], system: [ { text: "be brief" } ], inferenceConfig: { maxTokens: 50 } });
  });

  const tool = { name: "lookup", description: "Looks up", inputSchema: { type: "object", properties: { q: { type: "string" } } } };

  test("tools: a call out, its answer back in", async () => {
    const first = await chat({ ...input, tools: [tool], toolChoice: "required" } as any, ctx());
    expect(first).toMatchObject({ stopReason: "tool_use", toolCalls: [{ name: "lookup", input: { q: "x" } }] });
    expect(first.toolCalls![0]!.id).toStartWith("call_");
    fits(first, chatContract.output);
    const messages = [...input.messages, first.message, { role: "tool", toolCallId: first.toolCalls![0]!.id, content: "found" }];
    expect((await chat({ ...input, tools: [tool], messages } as any, ctx())).text).toBe("tool said: found");
  });

  const schema = { type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false };
  test("schema: the reply parsed as json", async () => {
    expect((await chat({ ...input, schema } as any, ctx())).json).toEqual({ n: 1 });
    expect(fake.requests[0]!.body.outputConfig.textFormat).toEqual({ type: "json_schema", structure: { jsonSchema: { name: "output", schema: JSON.stringify(schema) } } });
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

  test("two tool answers are one user turn", async () => {
    const toolCalls = [{ id: "a", name: "x", input: {} }, { id: "b", name: "x", input: {} }];
    const messages = [...input.messages, { role: "assistant", content: "", toolCalls }, { role: "tool", toolCallId: "a", content: "1" }, { role: "tool", toolCallId: "b", content: "2" }];
    await chat({ ...input, tools: [tool], toolChoice: { name: "lookup" }, messages } as any, ctx());
    const { messages: sent, toolConfig } = fake.requests[0]!.body;
    expect(sent.map((m: any) => [m.role, m.content.length])).toEqual([["user", 1], ["assistant", 2], ["user", 2]]);
    expect(toolConfig.toolChoice).toEqual({ tool: { name: "lookup" } });
  });

  test("an IAM access key signs the request", async () => {
    fake.script({ path: "/model/*/converse", body: { output: { message: { content: [{ text: "ok" }] } }, stopReason: "end_turn" } });
    const real = globalThis.fetch;
    let sent: Record<string, string> = {};
    globalThis.fetch = ((url: string, init: any) => ((sent = init.headers), real(url, { ...init, headers: { ...init.headers, authorization: "Bearer fake-bedrock-apikey" } }))) as any;
    try {
      await chat(input as any, ctx({ connections: { bedrock: { region: "us-east-1", accessKeyId: "fake-id", secretAccessKey: "fake-secret", apiBase: fake.url } } }));
    } finally {
      globalThis.fetch = real;
    }
    expect(sent.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=fake-id\/\d{8}\/us-east-1\/bedrock\/aws4_request, SignedHeaders=accept;content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/);
  });

  test("neither key: a configuration error, nothing sent", async () => {
    const e: any = await chat(input as any, ctx({ connections: { bedrock: { region: "us-east-1", apiBase: fake.url } } })).catch((e) => e);
    expect([e.message, e.code]).toEqual(["the bedrock connection has neither apiKey nor accessKeyId and secretAccessKey", undefined]);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("bedrock/invoke-model@1", () => {
  const input = { model: "amazon.titan-embed-text-v2:0", body: { inputText: "hi", dimensions: 256 } };

  test("POST /model/amazon.titan-embed-text-v2%3A0/invoke: what it sends and what it answers", async () => {
    const out = await invokeModel(input as any, ctx({ connections: { bedrock: { ...conn, ...{ apiKey: "fake-bedrock-apikey" }, apiBase: fake.url } } }));
    expect(out).toEqual({ body: { embedding: [ 0.1 ], inputTextTokenCount: 1 } } as any);
    fits(out, invokeModelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/model/amazon.titan-embed-text-v2%3A0/invoke");
    expect(req.body).toEqual({ inputText: "hi", dimensions: 256 });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [chat, { model: "us.amazon.nova-lite-v1:0", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 }, chatContract, "/model/us.amazon.nova-lite-v1%3A0/converse"],
  [invokeModel, { model: "amazon.titan-embed-text-v2:0", body: { inputText: "hi", dimensions: 256 } }, invokeModelContract, "/model/amazon.titan-embed-text-v2%3A0/invoke"],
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

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { bedrock: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
