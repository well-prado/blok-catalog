// gemini/embed@1 against the fake Gemini API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_KEY, fakeVector, startFakeGemini } from "../fake/server";
import contract from "../nodes/v1/gemini/embed/embed.contract.json";
import execute from "../nodes/v1/gemini/embed/embed";

const fake = startFakeGemini();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const MODEL = "fake-embedding";
const PATH = `/v1beta/models/${MODEL}:embedContent`;
const ctx = { runId: "run_1", stepKey: "run_1:embed", attempt: 1, stepStarts: 1, connections: { gemini: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1beta` } } };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("one text: its vector and the tokens it cost, the key only in the header", async () => {
  const out = await execute({ model: MODEL, text: "hello world" }, ctx);
  expect(out).toEqual({ vector: fakeVector("hello world"), vectors: [fakeVector("hello world")], usage: { inputTokens: 2, input: 2 } });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ path: PATH, body: { model: `models/${MODEL}`, content: { parts: [{ text: "hello world" }] } } });
  expect(req.headers.get("x-goog-api-key")).toBe(FAKE_KEY);
  expect(req.query.size).toBe(0);
});

test("no usageMetadata in the answer: usage 0", async () => {
  fake.script({ path: PATH, body: { embedding: { values: [0.5, 0.25] } } });
  expect(await execute({ model: MODEL, text: "x" }, ctx)).toEqual({ vector: [0.5, 0.25], vectors: [[0.5, 0.25]], usage: { inputTokens: 0, input: 0 } });
});

test("429: rate_limited", async () => {
  expect((await failure(execute({ model: BUSY_MODEL, text: "x" }, ctx))).code).toBe("rate_limited");
});

test("a 400: invalid_input", async () => {
  fake.script({ path: PATH, status: 400, body: { error: { code: 400, message: "Request payload size exceeds the limit.", status: "INVALID_ARGUMENT" } } });
  expect((await failure(execute({ model: MODEL, text: "x" }, ctx))).code).toBe("invalid_input");
});

test("a dropped connection: upstream_unavailable", async () => {
  fake.script({ path: PATH, drop: true });
  expect((await failure(execute({ model: MODEL, text: "x" }, ctx))).code).toBe("upstream_unavailable");
});

test("llm/embed@1 names: inputs is one batch call, dimensions as outputDimensionality", async () => {
  const out = await execute({ model: MODEL, inputs: ["a", "bb cc"], dimensions: 3 }, ctx);
  expect(out.vectors).toEqual([fakeVector("a"), fakeVector("bb cc")]);
  expect(out.vector).toEqual(fakeVector("a"));
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({
    path: `/v1beta/models/${MODEL}:batchEmbedContents`,
    body: { requests: [{ model: `models/${MODEL}`, content: { parts: [{ text: "a" }] }, outputDimensionality: 3 }, { content: { parts: [{ text: "bb cc" }] } }] },
  });
});

test("neither text nor inputs: invalid_input, nothing sent", async () => {
  expect((await failure(execute({ model: MODEL }, ctx))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});
