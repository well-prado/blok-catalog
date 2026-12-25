// The influxdb nodes against the fake InfluxDB: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import writePoints from "../nodes/v1/influxdb/write-points/write-points";
import writePointsContract from "../nodes/v1/influxdb/write-points/write-points.contract.json";
import query from "../nodes/v1/influxdb/query/query";
import queryContract from "../nodes/v1/influxdb/query/query.contract.json";
import querySql from "../nodes/v1/influxdb/query-sql/query-sql";
import querySqlContract from "../nodes/v1/influxdb/query-sql/query-sql.contract.json";
import queryFlux from "../nodes/v1/influxdb/query-flux/query-flux";
import queryFluxContract from "../nodes/v1/influxdb/query-flux/query-flux.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-influxdb-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { influxdb: { ...conn, url: fake.url } },
  ...over,
});

describe("influxdb/write-points@1", () => {
  const input = { bucket: "metrics", points: [ { measurement: "cpu load", tags: { host: "a,b" }, fields: { value: 1, n: 2, note: "say \"hi\"", up: true }, time: "2026-01-01T00:00:00Z" } ], integers: [ "n" ] };

  test("POST /api/v2/write: what it sends and what it answers", async () => {
    const out = await writePoints(input as any, ctx());
    expect(out).toEqual({ written: 1 } as any);
    fits(out, writePointsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/write");
    expect(Object.fromEntries(req.query)).toEqual({ bucket: "metrics", precision: "ms" });
  });

  test("the line protocol, escaped", async () => {
    await writePoints(input as any, ctx({ connections: { influxdb: { ...conn, org: "loja", url: fake.url } } }));
    expect(fake.requests[0]!.query.get("org")).toBe("loja");
    expect(fake.requests[0]!.body).toBe(String.raw`cpu\ load,host=a\,b value=1,n=2i,note="say \"hi\"",up=true 1767225600000`);
  });
});

describe("influxdb/query@1", () => {
  const input = { bucket: "metrics", q: "SELECT mean(value) FROM cpu WHERE host = $h GROUP BY host", params: { h: "a" } };

  test("GET /query: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ rows: [ { host: "a", time: "2026-01-01T00:00:00Z", mean: 1.5 } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/query");
    expect(Object.fromEntries(req.query)).toEqual({ db: "metrics", q: "SELECT mean(value) FROM cpu WHERE host = $h GROUP BY host", params: "{\"h\":\"a\"}" });
  });

  test("an error inside a 200", async () => {
    for (const [error, code] of [["database not found: nope", "not_found"], ["error in InfluxQL statement", "invalid_input"]] as const) {
      fake.script({ path: "/query", body: { results: [{ statement_id: 0, error }] } });
      expect((await failure(query(input, ctx()), queryContract, conn)).code).toBe(code);
    }
  });
});

describe("influxdb/query-sql@1", () => {
  const input = { database: "metrics", sql: "SELECT * FROM cpu WHERE host = $h", params: { h: "a" } };

  test("POST /api/v3/query_sql: what it sends and what it answers", async () => {
    const out = await querySql(input as any, ctx());
    expect(out).toEqual({ rows: [ { host: "a", time: "2026-01-01T00:00:00", value: 1.5 } ] } as any);
    fits(out, querySqlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v3/query_sql");
    expect(req.body).toEqual({ db: "metrics", q: "SELECT * FROM cpu WHERE host = $h", params: { h: "a" }, format: "json" });
  });
});

describe("influxdb/query-flux@1", () => {
  const input = { flux: "from(bucket: \"metrics\") |> range(start: 0)" };

  test("POST /api/v2/query: what it sends and what it answers", async () => {
    const out = await queryFlux(input as any, ctx());
    expect(out).toEqual({ rows: [ { table: 0, _time: "2026-01-01T00:00:00Z", _value: 1.5, n: 2, host: "a, \"b\"", up: true }, { table: 1, city: "" } ] } as any);
    fits(out, queryFluxContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/query");
    expect(req.body).toEqual({ query: "from(bucket: \"metrics\") |> range(start: 0)", dialect: { annotations: [ "datatype" ], header: true } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [writePoints, { bucket: "metrics", points: [ { measurement: "cpu load", tags: { host: "a,b" }, fields: { value: 1, n: 2, note: "say \"hi\"", up: true }, time: "2026-01-01T00:00:00Z" } ], integers: [ "n" ] }, writePointsContract, "/api/v2/write"],
  [query, { bucket: "metrics", q: "SELECT mean(value) FROM cpu WHERE host = $h GROUP BY host", params: { h: "a" } }, queryContract, "/query"],
  [querySql, { database: "metrics", sql: "SELECT * FROM cpu WHERE host = $h", params: { h: "a" } }, querySqlContract, "/api/v3/query_sql"],
  [queryFlux, { flux: "from(bucket: \"metrics\") |> range(start: 0)" }, queryFluxContract, "/api/v2/query"],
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
    const e: any = await run(input, ctx({ connections: { influxdb: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
