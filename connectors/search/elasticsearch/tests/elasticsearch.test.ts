// The elasticsearch nodes against the fake Elasticsearch: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import indexDocuments from "../nodes/v1/elasticsearch/index-documents/index-documents";
import indexDocumentsContract from "../nodes/v1/elasticsearch/index-documents/index-documents.contract.json";
import query from "../nodes/v1/elasticsearch/query/query";
import queryContract from "../nodes/v1/elasticsearch/query/query.contract.json";
import deleteDocuments from "../nodes/v1/elasticsearch/delete-documents/delete-documents";
import deleteDocumentsContract from "../nodes/v1/elasticsearch/delete-documents/delete-documents.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { elasticsearch: { ...conn, url: fake.url } },
  ...over,
});

describe("elasticsearch/index-documents@1", () => {
  const input = { index: "articles", documents: [ { id: 1, title: "Hello" } ] };

  test("POST /articles/_bulk: what it sends and what it answers", async () => {
    const out = await indexDocuments(input as any, ctx());
    expect(out).toEqual({ status: "done", count: 1 } as any);
    fits(out, indexDocumentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/articles/_bulk");
    expect(req.headers.get("content-type")).toBe("application/x-ndjson");
  });

  test("the lines of the bulk body", async () => {
    await indexDocuments({ index: "articles", documents: [{ id: 1, title: "Hello" }, { id: 2 }] }, ctx());
    expect(fake.requests[0]!.body).toBe('{"index":{"_id":"1"}}\n{"id":1,"title":"Hello"}\n{"index":{"_id":"2"}}\n{"id":2}\n');
  });

  test("waitVisible: the call ends once a search sees the documents", async () => {
    await indexDocuments({ ...input, waitVisible: true }, ctx());
    await deleteDocuments({ index: "articles", ids: ["1"], waitVisible: true }, ctx());
    await indexDocuments(input, ctx());
    expect(fake.requests.map((r) => r.query.get("refresh"))).toEqual(["wait_for", "wait_for", null]);
  });

  test("a document refused inside a 200: invalid_input, saying which", async () => {
    fake.script({ path: "/articles/_bulk", body: { errors: true, items: [{ index: { _id: "1", status: 400, error: { type: "mapper_parsing_exception", reason: "failed to parse field" } } }] } });
    const e = await failure(indexDocuments(input, ctx()), indexDocumentsContract, conn);
    expect([e.code, e.message]).toEqual(["invalid_input", "1: failed to parse field"]);
  });

  test("an API key or a user, when there is one", async () => {
    await indexDocuments(input, ctx({ connections: { elasticsearch: { url: fake.url, apiKey: "fake-key" } } }));
    await indexDocuments(input, ctx({ connections: { elasticsearch: { url: fake.url, username: "u", password: "p" } } }));
    expect(fake.requests.map((r) => r.headers.get("authorization"))).toEqual(["ApiKey fake-key", "Basic dTpw"]);
  });
});

describe("elasticsearch/query@1", () => {
  const input = { index: "articles", q: "hello", limit: 1, sort: [ { id: "asc" } ] };

  test("POST /articles/_search: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ hits: [ { title: "Hello", _id: "1", _score: null } ], total: 3, cursor: "[1]" } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/articles/_search");
    expect(req.body).toEqual({ query: { bool: { must: [ { simple_query_string: { query: "hello", default_operator: "and" } } ] } }, size: 1, sort: [ { id: "asc" } ], track_total_hits: true });
  });
});

describe("elasticsearch/delete-documents@1", () => {
  const input = { index: "articles", ids: [ "1", "2" ] };

  test("POST /articles/_bulk: what it sends and what it answers", async () => {
    const out = await deleteDocuments(input as any, ctx());
    expect(out).toEqual({ status: "done", count: 2 } as any);
    fits(out, deleteDocumentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/articles/_bulk");
    expect(req.headers.get("content-type")).toBe("application/x-ndjson");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [indexDocuments, { index: "articles", documents: [ { id: 1, title: "Hello" } ] }, indexDocumentsContract, "/articles/_bulk"],
  [query, { index: "articles", q: "hello", limit: 1, sort: [ { id: "asc" } ] }, queryContract, "/articles/_search"],
  [deleteDocuments, { index: "articles", ids: [ "1", "2" ] }, deleteDocumentsContract, "/articles/_bulk"],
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
    const e: any = await run(input, ctx({ connections: { elasticsearch: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
