// The vertex-ai nodes against the fake Vertex AI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import generate from "../nodes/v1/vertex-ai/generate/generate";
import generateContract from "../nodes/v1/vertex-ai/generate/generate.contract.json";
import embed from "../nodes/v1/vertex-ai/embed/embed";
import embedContract from "../nodes/v1/vertex-ai/embed/embed.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-vertex-ai-accesstoken", project: "fake-vertex-ai-project", location: "us-central1" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { vertex: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("vertex-ai/generate@1", () => {
  const input = { model: "gemini-3-flash", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 };

  test("POST /v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-3-flash:generateContent: what it sends and what it answers", async () => {
    const out = await generate(input as any, ctx());
    expect(out).toEqual({ text: "echo: hi", stopReason: "end_turn", model: "gemini-3-flash", message: { role: "assistant", content: [{ text: "hmm", thought: true }, { text: "echo: hi" }] }, usage: { input: 4, output: 5 } } as any);
    fits(out, generateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-3-flash:generateContent");
    expect(req.body).toEqual({ contents: [ { role: "user", parts: [ { text: "hi" } ] } ], systemInstruction: { parts: [ { text: "be brief" } ] }, generationConfig: { maxOutputTokens: 50 } });
  });

  test("schema: the reply parsed as json", async () => {
    expect((await generate({ ...input, schema: { type: "object" } } as any, ctx())).json).toEqual({ n: 1 });
  });

  test("a blocked prompt: provider_rejected, saying why", async () => {
    fake.script({ path: "/v1/projects/*/locations/*/publishers/google/models/*", body: { promptFeedback: { blockReason: "SAFETY" } } });
    expect((await failure(generate(input as any, ctx()), generateContract, conn)).message).toBe("Gemini blocked the prompt (SAFETY)");
  });

  test("no answer in time: timeout", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(Object.assign(new Error("slow"), { name: "TimeoutError" }))) as any;
    try {
      expect((await failure(generate(input as any, ctx()), generateContract, conn)).code).toBe("timeout");
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("vertex-ai/embed@1", () => {
  const input = { model: "gemini-embedding-001", inputs: [ "a", "b" ], dimensions: 2 };

  test("POST /v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-embedding-001:predict: what it sends and what it answers", async () => {
    const out = await embed(input as any, ctx());
    expect(out).toEqual({ vectors: [ [ 0, 0.5 ], [ 1, 0.5 ] ], usage: { input: 4 } } as any);
    fits(out, embedContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-embedding-001:predict");
    expect(req.body).toEqual({ instances: [ { content: "a" }, { content: "b" } ], parameters: { autoTruncate: false, outputDimensionality: 2 } });
  });

  test("no answer in time: timeout", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(Object.assign(new Error("slow"), { name: "TimeoutError" }))) as any;
    try {
      expect((await failure(embed(input as any, ctx()), embedContract, conn)).code).toBe("timeout");
    } finally {
      globalThis.fetch = real;
    }
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [generate, { model: "gemini-3-flash", system: "be brief", messages: [ { role: "user", content: "hi" } ], maxTokens: 50 }, generateContract, "/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-3-flash:generateContent"],
  [embed, { model: "gemini-embedding-001", inputs: [ "a", "b" ], dimensions: 2 }, embedContract, "/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-embedding-001:predict"],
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
    const e: any = await run(input, ctx({ connections: { vertex: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

describe("vertex-ai/generate@1 with tools", () => {
  const WEATHER = { name: "get_weather", description: "Weather for a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } };

  test("tools: two calls come back as toolCalls; message, with its signature, and the answers continue the turn", async () => {
    const other = { name: "get_time", inputSchema: { type: "object", properties: {} } };
    const first = await generate({ model: "gemini-3-flash", messages: [{ role: "user", content: "weather?" }], tools: [WEATHER, other] } as any, ctx());
    expect(first).toMatchObject({ text: "", stopReason: "tool_use", toolCalls: [{ id: "fc_0", name: "get_weather", input: { city: "text" } }, { id: "fc_1", name: "get_time" }] });
    expect(fake.requests[0]!.body.tools).toEqual([{ functionDeclarations: [{ name: "get_weather", description: "Weather for a city", parametersJsonSchema: WEATHER.inputSchema }, { name: "get_time", parametersJsonSchema: other.inputSchema }] }]);
    expect(fake.requests[0]!.body.toolConfig).toBeUndefined();

    const answers = [{ role: "tool", toolCallId: "fc_0", content: { tempC: 21 } }, { role: "tool", toolCallId: "fc_1", content: "no clock", isError: true }];
    const second = await generate({ model: "gemini-3-flash", messages: [{ role: "user", content: "weather?" }, first.message, ...answers], tools: [WEATHER] } as any, ctx());
    expect(second.text).toBe('tools said: [{"output":{"tempC":21}},{"error":"no clock"}]');
    expect(second.toolCalls).toBeUndefined();
    const { contents } = fake.requests[1]!.body;
    expect(contents[1]).toEqual({ role: "model", parts: first.message.content });
    expect(contents[2]).toEqual({ role: "user", parts: [{ functionResponse: { id: "fc_0", name: "get_weather", response: { output: { tempC: 21 } } } }, { functionResponse: { id: "fc_1", name: "get_time", response: { error: "no clock" } } }] });
  });

  test("the portable form: a call another model made goes with Google's word for no signature", async () => {
    const messages = [{ role: "user", content: "x" }, { role: "assistant", content: "Looking.", toolCalls: [{ id: "a", name: "get_weather", input: { city: "X" } }] }, { role: "tool", toolCallId: "a", content: "sun" }];
    await generate({ model: "gemini-3-flash", messages } as any, ctx());
    expect(fake.requests[0]!.body.contents[1]).toEqual({
      role: "model", parts: [{ text: "Looking." }, { functionCall: { id: "a", name: "get_weather", args: { city: "X" } }, thoughtSignature: "skip_thought_signature_validator" }],
    });
  });

  test("a call Gemini gave no id: its answer still finds its tool", async () => {
    fake.script({ path: "/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-3-flash:generateContent", body: { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "get_weather", args: {} } }] }, finishReason: "STOP" }] } });
    const first = await generate({ model: "gemini-3-flash", messages: [{ role: "user", content: "x" }], tools: [WEATHER] } as any, ctx());
    await generate({ model: "gemini-3-flash", messages: [{ role: "tool", toolCallId: first.toolCalls![0]!.id, content: "sun" }] } as any, ctx());
    expect(fake.requests[1]!.body.contents[0].parts).toEqual([{ functionResponse: { name: "get_weather", response: { output: "sun" } } }]);
  });

  test("toolChoice and strict: the API's modes; an answer to a call nobody made: invalid_input", async () => {
    const tools = [WEATHER];
    await generate({ model: "gemini-3-flash", messages: [{ role: "user", content: "x" }], tools, toolChoice: { name: "get_weather" } } as any, ctx());
    await generate({ model: "gemini-3-flash", messages: [{ role: "user", content: "x" }], tools, toolChoice: "none" } as any, ctx());
    await generate({ model: "gemini-3-flash", messages: [{ role: "user", content: "x" }], tools: [{ ...WEATHER, strict: true }] } as any, ctx());
    expect(fake.requests.map((r) => r.body.toolConfig.functionCallingConfig)).toEqual([{ mode: "ANY", allowedFunctionNames: ["get_weather"] }, { mode: "NONE" }, { mode: "VALIDATED" }]);
    const e: any = await generate({ model: "gemini-3-flash", messages: [{ role: "tool", toolCallId: "zz", content: "x" }] } as any, ctx()).catch((e) => e);
    expect(e.code).toBe("invalid_input");
  });
});
