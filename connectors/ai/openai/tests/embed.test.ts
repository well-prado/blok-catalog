// openai/embed@1 against the fake OpenAI API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_KEY, fakeVector, startFakeOpenAI } from "../fake/server";
import contract from "../nodes/v1/openai/embed/embed.contract.json";
import execute from "../nodes/v1/openai/embed/embed";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const MODEL = "fake-embedding";
const ctx = { runId: "run_1", stepKey: "run_1:embed", attempt: 1, stepStarts: 1, connections: { openai: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1` } } };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("one text: one vector and the tokens it cost", async () => {
  const out = await execute({ model: MODEL, input: "hello world" }, ctx);
  expect(out).toEqual({ vectors: [fakeVector("hello world")], usage: { inputTokens: 2, input: 2 } });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
  expect(fake.requests[0]).toMatchObject({ path: "/v1/embeddings", body: { model: MODEL, input: "hello world", encoding_format: "float" } });
  expect(fake.requests[0]!.body).not.toHaveProperty("dimensions");
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
});

test("a list: one vector per text, in input order", async () => {
  const out = await execute({ model: MODEL, input: ["a", "bb cc"] }, ctx);
  expect(out.vectors).toEqual([fakeVector("a"), fakeVector("bb cc")]);
  expect(out.usage).toEqual({ inputTokens: 3, input: 3 });
});

test("vectors follow each item's index, whatever order they arrive in", async () => {
  fake.script({
    path: "/v1/embeddings",
    body: { object: "list", data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }], usage: { prompt_tokens: 2, total_tokens: 2 } },
  });
  expect((await execute({ model: MODEL, input: ["a", "b"] }, ctx)).vectors).toEqual([[1], [2]]);
});

test("an empty list: invalid_input (OpenAI's 400)", async () => {
  expect((await failure(execute({ model: MODEL, input: [] }, ctx))).code).toBe("invalid_input");
});

test("429: rate_limited", async () => {
  expect((await failure(execute({ model: BUSY_MODEL, input: "x" }, ctx))).code).toBe("rate_limited");
});

test("a dropped connection: upstream_unavailable", async () => {
  fake.script({ path: "/v1/embeddings", drop: true });
  expect((await failure(execute({ model: MODEL, input: "x" }, ctx))).code).toBe("upstream_unavailable");
});

test("llm/embed@1 names: inputs as the list, dimensions passed on", async () => {
  const out = await execute({ model: MODEL, inputs: ["a", "b"], dimensions: 3 }, ctx);
  expect(out.vectors).toEqual([fakeVector("a"), fakeVector("b")]);
  expect(fake.requests[0]!.body).toMatchObject({ input: ["a", "b"], dimensions: 3 });
});

test("neither input nor inputs: invalid_input, nothing sent", async () => {
  expect((await failure(execute({ model: MODEL }, ctx))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("nothing listening: upstream_unavailable", async () => {
  const down = { ...ctx, connections: { openai: { apiKey: FAKE_KEY, apiBase: "http://127.0.0.1:1/v1" } } };
  expect((await failure(execute({ model: MODEL, input: "x" }, down))).code).toBe("upstream_unavailable");
});
