// azure-openai/embed@1 against the fake Azure OpenAI resource.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { BUSY_DEPLOYMENT, FAKE_KEY, startFakeAzure } from "../fake/server";
import { fakeVector } from "../fake/chat";
import contract from "../nodes/v1/azure-openai/embed/embed.contract.json";
import execute from "../nodes/v1/azure-openai/embed/embed";

const fake = startFakeAzure();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = (over: Record<string, unknown> = {}) => ({ connections: { "azure-openai": { endpoint: fake.url, apiKey: FAKE_KEY, ...over } } });

test("answers one vector per text in input order, even when the service answers them out of order", async () => {
  const out = await execute({ model: "embed-small", inputs: ["one", "two words"], dimensions: 3 }, ctx());
  expect(out).toEqual({ vectors: [fakeVector("one"), fakeVector("two words")], usage: { input: 3 } });
  expect(Object.keys(out).sort()).toEqual([...contract.output.required].sort());
  const req = fake.requests[0]!;
  expect(req.path).toBe("/openai/deployments/embed-small/embeddings");
  expect(req.body).toEqual({ input: ["one", "two words"], dimensions: 3 });
});

test("429: rate_limited", async () => {
  const e: any = await execute({ model: BUSY_DEPLOYMENT, inputs: ["x"] }, ctx()).catch((e) => e);
  expect(e.code).toBe("rate_limited");
  expect(contract.errors).toContain(e.code);
});

test("a wrong key: unauthorized", async () => {
  const e: any = await execute({ model: "embed-small", inputs: ["x"] }, ctx({ apiKey: "nope" })).catch((e) => e);
  expect(e.code).toBe("unauthorized");
});

test("nothing listening: upstream_unavailable", async () => {
  const e: any = await execute({ model: "embed-small", inputs: ["x"] }, ctx({ endpoint: "http://127.0.0.1:9" })).catch((e) => e);
  expect(e.code).toBe("upstream_unavailable");
});
