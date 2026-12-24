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
    expect(out).toEqual({ text: "echo: hi", stopReason: "end_turn", model: "gemini-3-flash", usage: { input: 4, output: 5 } } as any);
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
