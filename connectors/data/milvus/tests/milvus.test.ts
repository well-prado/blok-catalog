// The milvus nodes against the fake Milvus: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsert from "../nodes/v1/milvus/upsert/upsert";
import upsertContract from "../nodes/v1/milvus/upsert/upsert.contract.json";
import query from "../nodes/v1/milvus/query/query";
import queryContract from "../nodes/v1/milvus/query/query.contract.json";
import deleteVectors from "../nodes/v1/milvus/delete-vectors/delete-vectors";
import deleteVectorsContract from "../nodes/v1/milvus/delete-vectors/delete-vectors.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-milvus-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { milvus: { ...conn, url: fake.url } },
  ...over,
});

describe("milvus/upsert@1", () => {
  const input = { collection: "docs", items: [ { id: "a", vector: [ 0.1, 0.2 ], metadata: { lang: "pt" } } ] };

  test("POST /v2/vectordb/entities/upsert: what it sends and what it answers", async () => {
    const out = await upsert(input as any, ctx());
    expect(out).toEqual({ upserted: 1 } as any);
    fits(out, upsertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/vectordb/entities/upsert");
    expect(req.body).toEqual({ collectionName: "docs", data: [ { lang: "pt", id: "a", vector: [ 0.1, 0.2 ] } ] });
  });

  test.each([
    ["rate limit exceeded", "rate_limited"],
    ["collection not found[collection=docs]", "not_found"],
    ["can't find collection[database=default][collection=nope]", "not_found"],
    ["the length(3) of float data should divide the dim(2)", "invalid_input"],
  ])("HTTP 200 with a code, %s: %s", async (message, code) => {
    fake.script({ path: "/v2/vectordb/entities/upsert", body: { code: 1100, message } });
    expect((await failure(upsert(input, ctx()), upsertContract, conn)).code).toBe(code);
  });
});

describe("milvus/query@1", () => {
  const input = { collection: "docs", vector: [ 0.1, 0.2 ], topK: 1, filter: { lang: "pt", tag: [ "a", "b" ] } };

  test("POST /v2/vectordb/entities/search: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ matches: [ { id: "a", score: 0.9, metadata: { lang: "pt" } } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/vectordb/entities/search");
    expect(req.body).toEqual({ collectionName: "docs", data: [ [ 0.1, 0.2 ] ], annsField: "vector", limit: 1, filter: "lang == \"pt\" and tag in [\"a\",\"b\"]", outputFields: [ "*" ] });
  });

  test("a filter key that is not a field name: invalid_input, nothing sent", async () => {
    expect((await failure(query({ ...input, filter: { 'a == 1 or "x"': 1 } }, ctx()), queryContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("milvus/delete-vectors@1", () => {
  const input = { collection: "docs", ids: [ "a" ] };

  test("POST /v2/vectordb/entities/delete: what it sends and what it answers", async () => {
    const out = await deleteVectors(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteVectorsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/vectordb/entities/delete");
    expect(req.body).toEqual({ collectionName: "docs", filter: "id in [\"a\"]" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsert, { collection: "docs", items: [ { id: "a", vector: [ 0.1, 0.2 ], metadata: { lang: "pt" } } ] }, upsertContract, "/v2/vectordb/entities/upsert"],
  [query, { collection: "docs", vector: [ 0.1, 0.2 ], topK: 1, filter: { lang: "pt", tag: [ "a", "b" ] } }, queryContract, "/v2/vectordb/entities/search"],
  [deleteVectors, { collection: "docs", ids: [ "a" ] }, deleteVectorsContract, "/v2/vectordb/entities/delete"],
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
    const e: any = await run(input, ctx({ connections: { milvus: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
