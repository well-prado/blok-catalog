// cohere/rerank@1 against the fake Cohere v2 rerank: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, MODEL, startFakeCohere } from "../fake/server";
import contract from "../nodes/v1/cohere/rerank/rerank.contract.json";
import rerank, { settings } from "../nodes/v1/cohere/rerank/rerank";

const fake = startFakeCohere();
const silent = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
afterAll(() => {
  fake.stop();
  silent.stop(true);
});
beforeEach(() => {
  fake.reset();
  settings.timeoutMs = 30_000;
});

const ctx = (conn: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:rerank",
  attempt: 1,
  stepStarts: 1,
  connections: { cohere: { apiKey: FAKE_KEY, apiBase: fake.url, ...conn } },
});
const documents = ["Pix refunds take one day", "How to cancel a boleto", "Refunds for card payments and Pix"];
const input = { model: MODEL, query: "pix refunds", documents };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("POSTs /v2/rerank with the bearer key; answers index and score best first, and the search units", async () => {
  const out = await rerank({ ...input, topN: 2, maxTokensPerDoc: 512 }, ctx());
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: "/v2/rerank",
    body: { model: MODEL, query: "pix refunds", documents, top_n: 2, max_tokens_per_doc: 512 },
  });
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  expect(out).toEqual({ results: [{ index: 0, score: 1 }, { index: 2, score: 1 }], usage: { searchUnits: 1 } });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
});

test("no topN: every document, ranked", async () => {
  const out = await rerank(input, ctx());
  expect(out.results.map((r) => r.index)).toEqual([0, 2, 1]);
  expect(fake.requests[0]!.body).not.toHaveProperty("top_n");
});

describe("refused locally (invalid_input), nothing sent", () => {
  for (const [name, bad] of [
    ["an empty query", { ...input, query: "" }],
    ["no documents", { ...input, documents: [] }],
    ["a document that is not a string", { ...input, documents: ["a", 1] }],
    ["topN 0", { ...input, topN: 0 }],
    ["no model", { ...input, model: "" }],
  ] as [string, any][])
    test(name, async () => {
      expect((await failure(rerank(bad, ctx()))).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
});

describe("errors", () => {
  test("no apiKey: unauthorized, nothing sent", async () => {
    expect((await failure(rerank(input, ctx({ apiKey: undefined })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
  test("a wrong key (401) or an invalid token (498): unauthorized", async () => {
    expect((await failure(rerank(input, ctx({ apiKey: "wrong" })))).code).toBe("unauthorized");
    fake.script({ path: "/v2/rerank", status: 498, body: { message: "invalid token" } });
    expect((await failure(rerank(input, ctx()))).code).toBe("unauthorized");
  });
  test("an unknown model: not_found with Cohere's words", async () => {
    const e = await failure(rerank({ ...input, model: "rerank-nope" }, ctx()));
    expect(e.code).toBe("not_found");
    expect(e.message).toContain("rerank-nope");
  });
  test("400 and 422: invalid_input", async () => {
    fake.script({ path: "/v2/rerank", status: 400, body: { message: "too many documents" } }, { path: "/v2/rerank", status: 422, body: { message: "unprocessable" } });
    expect((await failure(rerank(input, ctx()))).code).toBe("invalid_input");
    expect((await failure(rerank(input, ctx()))).code).toBe("invalid_input");
  });
  test("402 (billing limit): quota_exceeded, not retried", async () => {
    fake.script({ path: "/v2/rerank", status: 402, body: { message: "Please add a payment method" } });
    expect((await failure(rerank(input, ctx()))).code).toBe("quota_exceeded");
    expect(contract.retryable).not.toContain("quota_exceeded");
  });
  test("403: forbidden", async () => {
    fake.script({ path: "/v2/rerank", status: 403, body: { message: "forbidden" } });
    expect((await failure(rerank(input, ctx()))).code).toBe("forbidden");
  });
  test("429: rate_limited", async () => {
    fake.script({ path: "/v2/rerank", status: 429, body: { message: "You are using a Trial key, which is limited to 10 API calls / minute." } });
    expect((await failure(rerank(input, ctx()))).code).toBe("rate_limited");
  });
  test("5xx and a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v2/rerank", status: 503, body: { message: "unavailable" } }, { path: "/v2/rerank", drop: true, times: 2 });
    expect((await failure(rerank(input, ctx()))).code).toBe("upstream_unavailable");
    expect((await failure(rerank(input, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(rerank(input, ctx({ apiBase: "http://127.0.0.1:1" })))).code).toBe("upstream_unavailable");
  });
  test("no answer in time: timeout, retryable (a rerank changes nothing)", async () => {
    settings.timeoutMs = 100;
    expect((await failure(rerank(input, ctx({ apiBase: `http://127.0.0.1:${silent.port}` })))).code).toBe("timeout");
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  });
  test("a key echoed in an error message is masked", async () => {
    fake.script({ path: "/v2/rerank", status: 400, body: { message: `bad key ${FAKE_KEY} used` } });
    expect((await failure(rerank(input, ctx()))).message).toContain("***");
  });
});
