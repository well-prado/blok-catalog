// The cratedb nodes against the fake CrateDB: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import query from "../nodes/v1/cratedb/query/query";
import queryContract from "../nodes/v1/cratedb/query/query.contract.json";
import execute from "../nodes/v1/cratedb/execute/execute";
import executeContract from "../nodes/v1/cratedb/execute/execute.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { user: "fake-cratedb-user", password: "fake-cratedb-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { cratedb: { ...conn, url: fake.url } },
  ...over,
});

describe("cratedb/query@1", () => {
  const input = { sql: "select id, name from t where id > ?", args: [ 1 ] };

  test("POST /_sql: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ rows: [ { id: 2, name: "Ada" } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/_sql");
    expect(req.body).toEqual({ stmt: "select id, name from t where id > ?", args: [ 1 ] });
  });
});

describe("cratedb/execute@1", () => {
  const input = { sql: "insert into t (id, name) values (?, ?)", bulkArgs: [ [ 1, "Ada" ], [ 2, "Bob" ] ] };

  test("POST /_sql: what it sends and what it answers", async () => {
    const out = await execute(input as any, ctx());
    expect(out).toEqual({ status: "done", rows: 1 } as any);
    fits(out, executeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/_sql");
    expect(req.body).toEqual({ stmt: "insert into t (id, name) values (?, ?)", bulk_args: [ [ 1, "Ada" ], [ 2, "Bob" ] ] });
  });

  test("a step that has started before sends nothing: maybe_done", async () => {
    const out = await execute(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_done");
    fits(out, executeContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a row it refuses: provider_rejected, saying the others were written", async () => {
    fake.script({ path: "/_sql", body: { cols: [], results: [{ rowcount: 1 }, { rowcount: -2 }] } });
    expect((await failure(execute(input as any, ctx()), executeContract, conn)).message).toContain("refused 1 of 2");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [query, { sql: "select id, name from t where id > ?", args: [ 1 ] }, queryContract, "/_sql"],
  [execute, { sql: "insert into t (id, name) values (?, ?)", bulkArgs: [ [ 1, "Ada" ], [ 2, "Bob" ] ] }, executeContract, "/_sql"],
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
    const e: any = await run(input, ctx({ connections: { cratedb: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
