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
  expect(e.retryable).toBe(e.code !== "openai_refused");
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("one text: one vector and the tokens it cost", async () => {
  const out = await execute({ model: MODEL, input: "hello world" }, ctx);
  expect(out).toEqual({ vectors: [fakeVector("hello world")], usage: { inputTokens: 2 } });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
  expect(fake.requests[0]).toMatchObject({ path: "/v1/embeddings", body: { model: MODEL, input: "hello world", encoding_format: "float" } });
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
});

test("a list: one vector per text, in input order", async () => {
  const out = await execute({ model: MODEL, input: ["a", "bb cc"] }, ctx);
  expect(out.vectors).toEqual([fakeVector("a"), fakeVector("bb cc")]);
  expect(out.usage).toEqual({ inputTokens: 3 });
});

test("vectors follow each item's index, whatever order they arrive in", async () => {
  fake.script({
    path: "/v1/embeddings",
    body: { object: "list", data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }], usage: { prompt_tokens: 2, total_tokens: 2 } },
  });
  expect((await execute({ model: MODEL, input: ["a", "b"] }, ctx)).vectors).toEqual([[1], [2]]);
});

test("an empty list: openai_refused", async () => {
  expect((await failure(execute({ model: MODEL, input: [] }, ctx))).code).toBe("openai_refused");
});

test("429: openai_rate_limited", async () => {
  expect((await failure(execute({ model: BUSY_MODEL, input: "x" }, ctx))).code).toBe("openai_rate_limited");
});

test("a dropped connection: openai_unreachable", async () => {
  fake.script({ path: "/v1/embeddings", drop: true });
  expect((await failure(execute({ model: MODEL, input: "x" }, ctx))).code).toBe("openai_unreachable");
});
