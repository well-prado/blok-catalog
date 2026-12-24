// The bigquery nodes against the fake BigQuery: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import query from "../nodes/v1/bigquery/query/query";
import queryContract from "../nodes/v1/bigquery/query/query.contract.json";
import insertRows from "../nodes/v1/bigquery/insert-rows/insert-rows";
import insertRowsContract from "../nodes/v1/bigquery/insert-rows/insert-rows.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-bigquery-accesstoken", projectId: "fake-bigquery-projectid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("bigquery/query@1", () => {
  const input = { sql: "select name, n from t where name = @name", params: { name: "Ada", ids: [ 1, 2 ] } };

  test("POST /bigquery/v2/projects/fake-bigquery-projectid/queries: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ rows: [ { name: "Ada", n: 3, ok: true, tags: [ "a" ], at: { x: 1.5 } } ], totalRows: 1, affectedRows: 0, bytesProcessed: 64 } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/bigquery/v2/projects/fake-bigquery-projectid/queries");
    expect(req.body).toEqual({ query: "select name, n from t where name = @name", useLegacySql: false, maxResults: 1000, timeoutMs: 100000, requestId: "86dbfae4c92cd3869c30e7e9d16259184083", parameterMode: "NAMED", queryParameters: [ { name: "name", parameterType: { type: "STRING" }, parameterValue: { value: "Ada" } }, { name: "ids", parameterType: { type: "ARRAY", arrayType: { type: "INT64" } }, parameterValue: { arrayValues: [ { value: "1" }, { value: "2" } ] } } ] });
  });

  test("still running after the wait: timeout", async () => {
    fake.script({ path: "/bigquery/v2/projects/*/queries", body: { jobComplete: false, jobReference: { jobId: "j1" } } });
    const e = await failure(query(input, ctx()), queryContract, conn);
    expect([e.code, e.message]).toEqual(["timeout", "the query is still running after 100 s (job j1)"]);
  });
});

describe("bigquery/insert-rows@1", () => {
  const input = { dataset: "d", table: "t", rows: [ { name: "Ada" }, { nope: 1 } ] };

  test("POST /bigquery/v2/projects/fake-bigquery-projectid/datasets/d/tables/t/insertAll: what it sends and what it answers", async () => {
    const out = await insertRows(input as any, ctx());
    expect(out).toEqual({ inserted: 1, refused: [ { index: 1, message: "no such field: nope." } ] } as any);
    fits(out, insertRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/bigquery/v2/projects/fake-bigquery-projectid/datasets/d/tables/t/insertAll");
    expect(req.body).toEqual({ skipInvalidRows: true, rows: [ { insertId: "run_1:step:0", json: { name: "Ada" } }, { insertId: "run_1:step:1", json: { nope: 1 } } ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [query, { sql: "select name, n from t where name = @name", params: { name: "Ada", ids: [ 1, 2 ] } }, queryContract, "/bigquery/v2/projects/fake-bigquery-projectid/queries"],
  [insertRows, { dataset: "d", table: "t", rows: [ { name: "Ada" }, { nope: 1 } ] }, insertRowsContract, "/bigquery/v2/projects/fake-bigquery-projectid/datasets/d/tables/t/insertAll"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
