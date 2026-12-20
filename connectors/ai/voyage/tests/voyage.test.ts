// voyage/embed@1 and voyage/rerank@1 against the fake Voyage AI API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { EMBED_MODEL, FAKE_KEY, RERANK_MODEL, fakeVector, startFakeVoyage } from "../fake/server";
import embedContract from "../nodes/v1/voyage/embed/embed.contract.json";
import rerankContract from "../nodes/v1/voyage/rerank/rerank.contract.json";
import embed from "../nodes/v1/voyage/embed/embed";
import rerank from "../nodes/v1/voyage/rerank/rerank";
import { settings } from "../nodes/v1/voyage/lib/client";

const fake = startFakeVoyage();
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
  stepKey: "run_1:embed",
  attempt: 1,
  stepStarts: 1,
  connections: { voyage: { apiKey: FAKE_KEY, apiBase: fake.url, ...conn } },
});

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

// Each node with an input that reaches Voyage, for the error tests both share.
const nodes = [
  { name: "voyage/embed@1", path: "/v1/embeddings", contract: embedContract, run: (c: any) => embed({ model: EMBED_MODEL, inputs: ["hi"] }, c) },
  { name: "voyage/rerank@1", path: "/v1/rerank", contract: rerankContract, run: (c: any) => rerank({ model: RERANK_MODEL, query: "q", documents: ["d"] }, c) },
];

describe("voyage/embed@1", () => {
  test("POSTs /v1/embeddings with the bearer key; answers one vector per input, in order, and the tokens", async () => {
    const out = await embed({ model: EMBED_MODEL, inputs: ["pix refunds", "boleto due date"], inputType: "document", dimensions: 8, truncation: false }, ctx());
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/v1/embeddings",
      body: { model: EMBED_MODEL, input: ["pix refunds", "boleto due date"], input_type: "document", output_dimension: 8, truncation: false },
    });
    expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(out).toEqual({
      vectors: [fakeVector("pix refunds", 8, "document"), fakeVector("boleto due date", 8, "document")],
      usage: { inputTokens: 5 },
    });
    expect(Object.keys(out).sort()).toEqual(Object.keys(embedContract.output.properties).sort());
  });

  test("the defaults: no input_type, dimension or truncation sent", async () => {
    await embed({ model: EMBED_MODEL, inputs: ["a"] }, ctx());
    expect(fake.requests[0]!.body).toEqual({ model: EMBED_MODEL, input: ["a"] });
  });

  test("answers out of order are put back in input order", async () => {
    fake.script({
      path: "/v1/embeddings",
      body: { object: "list", data: [{ embedding: [2], index: 1 }, { embedding: [1], index: 0 }], model: EMBED_MODEL, usage: { total_tokens: 2 } },
    });
    expect((await embed({ model: EMBED_MODEL, inputs: ["a", "b"] }, ctx())).vectors).toEqual([[1], [2]]);
  });

  test("refused locally (invalid_input), nothing sent", async () => {
    for (const bad of [
      { model: EMBED_MODEL, inputs: [] },
      { model: EMBED_MODEL, inputs: [""] },
      { model: "", inputs: ["a"] },
      { model: EMBED_MODEL, inputs: ["a"], inputType: "passage" },
      { model: EMBED_MODEL, inputs: ["a"], dimensions: 0 },
    ])
      expect((await failure(embed(bad as any, ctx()), embedContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a model Voyage does not serve: invalid_input with Voyage's words", async () => {
    const e = await failure(embed({ model: "voyage-nope", inputs: ["a"] }, ctx()), embedContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("voyage-nope");
  });
});

describe("voyage/rerank@1", () => {
  test("POSTs /v1/rerank; answers index and score best first, and the tokens", async () => {
    const out = await rerank({ model: RERANK_MODEL, query: "pix refunds", documents: ["Pix refunds take one day", "boleto", "refunds by pix"], topN: 2, truncation: true }, ctx());
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/v1/rerank",
      body: { model: RERANK_MODEL, query: "pix refunds", documents: ["Pix refunds take one day", "boleto", "refunds by pix"], top_k: 2, truncation: true },
    });
    expect(out).toEqual({ results: [{ index: 0, score: 1 }, { index: 2, score: 1 }], usage: { inputTokens: 15 } });
    expect(Object.keys(out).sort()).toEqual(Object.keys(rerankContract.output.properties).sort());
  });

  test("refused locally (invalid_input), nothing sent", async () => {
    for (const bad of [
      { model: RERANK_MODEL, query: "", documents: ["a"] },
      { model: RERANK_MODEL, query: "q", documents: [] },
      { model: RERANK_MODEL, query: "q", documents: ["a"], topN: 0 },
    ])
      expect((await failure(rerank(bad as any, ctx()), rerankContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

for (const n of nodes)
  describe(`${n.name} errors`, () => {
    test("no apiKey: unauthorized, nothing sent", async () => {
      expect((await failure(n.run(ctx({ apiKey: undefined })), n.contract)).code).toBe("unauthorized");
      expect(fake.requests).toHaveLength(0);
    });
    test("a wrong key: unauthorized", async () => {
      expect((await failure(n.run(ctx({ apiKey: "wrong" })), n.contract)).code).toBe("unauthorized");
    });
    test("403: forbidden", async () => {
      fake.script({ path: n.path, status: 403, body: { detail: "Forbidden" } });
      expect((await failure(n.run(ctx()), n.contract)).code).toBe("forbidden");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: n.path, status: 429, body: { detail: "Rate limit exceeded" } });
      expect((await failure(n.run(ctx()), n.contract)).code).toBe("rate_limited");
    });
    test("5xx and a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: n.path, status: 502, body: { detail: "Bad Gateway" } }, { path: n.path, drop: true, times: 2 });
      expect((await failure(n.run(ctx()), n.contract)).code).toBe("upstream_unavailable");
      expect((await failure(n.run(ctx()), n.contract)).code).toBe("upstream_unavailable");
    });
    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(n.run(ctx({ apiBase: "http://127.0.0.1:1" })), n.contract)).code).toBe("upstream_unavailable");
    });
    test("no answer in time: timeout, retryable (nothing changes outside the call)", async () => {
      settings.timeoutMs = 100;
      expect((await failure(n.run(ctx({ apiBase: `http://127.0.0.1:${silent.port}` })), n.contract)).code).toBe("timeout");
      expect(n.contract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
    });
    test("a key echoed in an error message is masked", async () => {
      fake.script({ path: n.path, status: 400, body: { detail: `key ${FAKE_KEY} is malformed` } });
      const e = await failure(n.run(ctx()), n.contract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("***");
    });
  });
