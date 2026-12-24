// The weaviate nodes against the fake Weaviate: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsert from "../nodes/v1/weaviate/upsert/upsert";
import upsertContract from "../nodes/v1/weaviate/upsert/upsert.contract.json";
import query from "../nodes/v1/weaviate/query/query";
import queryContract from "../nodes/v1/weaviate/query/query.contract.json";
import deleteVector from "../nodes/v1/weaviate/delete-vector/delete-vector";
import deleteVectorContract from "../nodes/v1/weaviate/delete-vector/delete-vector.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { weaviate: { ...conn, url: fake.url } },
  ...over,
});

describe("weaviate/upsert@1", () => {
  const input = { collection: "Documents", items: [ { id: "11111111-1111-4111-8111-111111111111", vector: [ 0.1, 0.2 ], metadata: { lang: "pt" } } ] };

  test("POST /v1/batch/objects: what it sends and what it answers", async () => {
    const out = await upsert(input as any, ctx());
    expect(out).toEqual({ upserted: 1 } as any);
    fits(out, upsertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/batch/objects");
    expect(req.body).toEqual({ objects: [ { class: "Documents", id: "11111111-1111-4111-8111-111111111111", vector: [ 0.1, 0.2 ], properties: { lang: "pt", blokId: "11111111-1111-4111-8111-111111111111" } } ] });
  });

  test("an id that is not a UUID becomes one, always the same", async () => {
    for (let k = 0; k < 2; k++) await upsert({ ...input, items: [{ id: "doc-1", vector: [1] }] }, ctx());
    const [one, two] = fake.requests.map((r) => r.body.objects[0]);
    expect(one.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(one).toEqual(two);
    expect(one.properties).toEqual({ blokId: "doc-1" });
  });

  test("an object refused inside the batch: invalid_input, saying which", async () => {
    fake.script({ path: "/v1/batch/objects", body: [{ id: "x", properties: { blokId: "doc-1" }, result: { status: "FAILED", errors: { error: [{ message: "vector lengths don't match" }] } } }] });
    const e = await failure(upsert(input, ctx()), upsertContract, conn);
    expect([e.code, e.message]).toEqual(["invalid_input", "doc-1: vector lengths don't match"]);
  });

  test("the API key, when there is one", async () => {
    await upsert(input, ctx({ connections: { weaviate: { url: fake.url, apiKey: "fake-key" } } }));
    expect(fake.requests[0]!.headers.get("authorization")).toBe("Bearer fake-key");
  });
});

describe("weaviate/query@1", () => {
  const input = { collection: "Documents", vector: [ 0.1, 0.2 ], topK: 1, filter: { lang: "pt" }, fields: [ "lang" ] };

  test("POST /v1/graphql: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ matches: [ { id: "doc-1", score: 0.75, metadata: { lang: "pt" } } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/graphql");
    expect(req.body).toEqual({ query: "{ Get { Documents(limit: 1, nearVector: {vector: [0.1,0.2]}, where: {path: [\"lang\"], operator: Equal, valueText: \"pt\"}) { blokId lang _additional { id distance } } } }" });
  });

  test("two filters are And; a name that is GraphQL is refused", async () => {
    await query({ ...input, filter: { lang: "pt", year: 2026 } }, ctx());
    expect(fake.requests[0]!.body.query).toContain('where: {operator: And, operands: [{path: ["lang"], operator: Equal, valueText: "pt"}, {path: ["year"], operator: Equal, valueInt: 2026}]}');
    expect((await failure(query({ ...input, fields: ["a } b"] }, ctx()), queryContract, conn)).code).toBe("invalid_input");
  });

  test("GraphQL errors with HTTP 200: invalid_input", async () => {
    fake.script({ path: "/v1/graphql", body: { errors: [{ message: "Cannot query field" }] } });
    expect((await failure(query(input, ctx()), queryContract, conn)).message).toBe("Cannot query field");
  });
});

describe("weaviate/delete-vector@1", () => {
  const input = { collection: "Documents", id: "11111111-1111-4111-8111-111111111111" };

  test("DELETE /v1/objects/Documents/11111111-1111-4111-8111-111111111111: what it sends and what it answers", async () => {
    const out = await deleteVector(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteVectorContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/v1/objects/Documents/11111111-1111-4111-8111-111111111111");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsert, { collection: "Documents", items: [ { id: "11111111-1111-4111-8111-111111111111", vector: [ 0.1, 0.2 ], metadata: { lang: "pt" } } ] }, upsertContract, "/v1/batch/objects"],
  [query, { collection: "Documents", vector: [ 0.1, 0.2 ], topK: 1, filter: { lang: "pt" }, fields: [ "lang" ] }, queryContract, "/v1/graphql"],
  [deleteVector, { collection: "Documents", id: "11111111-1111-4111-8111-111111111111" }, deleteVectorContract, "/v1/objects/Documents/11111111-1111-4111-8111-111111111111"],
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
    const e: any = await run(input, ctx({ connections: { weaviate: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
