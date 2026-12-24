// The ollama nodes against the fake Ollama: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import chat from "../nodes/v1/ollama/chat/chat";
import chatContract from "../nodes/v1/ollama/chat/chat.contract.json";
import embed from "../nodes/v1/ollama/embed/embed";
import embedContract from "../nodes/v1/ollama/embed/embed.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { ollama: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("ollama/chat@1", () => {
  const input = { model: "m1", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 };

  test("POST /api/chat: what it sends and what it answers", async () => {
    const out = await chat(input as any, ctx());
    expect(out).toEqual({ text: "echo: hi", stopReason: "end_turn", message: { role: "assistant", content: "echo: hi" }, usage: { input: 4, output: 3 }, model: "m1" } as any);
    fits(out, chatContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/chat");
    expect(req.body).toEqual({ model: "m1", stream: false, messages: [ { role: "system", content: "be brief" }, { role: "user", content: "hi" } ], options: { num_predict: 50 } });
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
    expect(fake.requests[0]!.body.format).toEqual(schema);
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

  test("a tool's answer names the tool; an apiKey goes as a Bearer token", async () => {
    const messages = [{ role: "assistant", content: "", toolCalls: [{ id: "c1", name: "lookup", input: { q: "x" } }] }, { role: "tool", toolCallId: "c1", content: { ok: true } }];
    await chat({ model: "m1", messages } as any, ctx({ connections: { ollama: { apiKey: "fake-ollama-apikey", apiBase: fake.url } } }));
    expect(fake.requests[0]!.body.messages[1]).toEqual({ role: "tool", tool_name: "lookup", content: '{"ok":true}' });
    expect(fake.requests[0]!.headers.get("authorization")).toBe("Bearer fake-ollama-apikey");
  });
});

describe("ollama/embed@1", () => {
  const input = { model: "embeddinggemma", inputs: [ "a", "b" ] };

  test("POST /api/embed: what it sends and what it answers", async () => {
    const out = await embed(input as any, ctx());
    expect(out).toEqual({ vectors: [ [ 1, 0 ], [ 0, 1 ] ], usage: { input: 2 } } as any);
    fits(out, embedContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/embed");
    expect(req.body).toEqual({ model: "embeddinggemma", input: [ "a", "b" ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [chat, { model: "m1", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 }, chatContract, "/api/chat"],
  [embed, { model: "embeddinggemma", inputs: [ "a", "b" ] }, embedContract, "/api/embed"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });
});
