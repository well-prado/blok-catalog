// The clickhouse nodes against a real ClickHouse in Docker (fake/server.ts), and against a scripted HTTP server for the
// outages a real one cannot be told to have.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { PASSWORD, startClickhouse } from "../fake/server";
import execute from "../nodes/v1/clickhouse/execute/execute";
import executeContract from "../nodes/v1/clickhouse/execute/execute.contract.json";
import insert from "../nodes/v1/clickhouse/insert/insert";
import insertContract from "../nodes/v1/clickhouse/insert/insert.contract.json";
import query from "../nodes/v1/clickhouse/query/query";
import queryContract from "../nodes/v1/clickhouse/query/query.contract.json";

let server: Awaited<ReturnType<typeof startClickhouse>>;
beforeAll(async () => {
  server = await startClickhouse();
  server.sql(`
    CREATE TABLE plain (id UInt64, page String, at DateTime('UTC')) ENGINE = MergeTree ORDER BY id;
    CREATE TABLE keyed (id UInt64, page String) ENGINE = MergeTree ORDER BY id SETTINGS non_replicated_deduplication_window = 100;
    CREATE TABLE per_page (page String, n UInt64) ENGINE = SummingMergeTree ORDER BY page SETTINGS non_replicated_deduplication_window = 100;
    CREATE MATERIALIZED VIEW per_page_mv TO per_page AS SELECT page, count() AS n FROM keyed GROUP BY page;
    CREATE TABLE split (id UInt64) ENGINE = MergeTree PARTITION BY id ORDER BY id;
    CREATE USER reader IDENTIFIED BY 'fake-reader'; GRANT SELECT ON app.plain TO reader;
    CREATE USER locked IDENTIFIED BY 'fake-locked' SETTINGS readonly = 1; GRANT SELECT ON app.plain TO locked;`);
}, 120_000);
afterAll(() => server?.stop());
beforeEach(() => void server.sql("TRUNCATE TABLE plain; TRUNCATE TABLE keyed; TRUNCATE TABLE per_page"));

const ctx = (over: object = {}, conn: object = {}): any => ({
  stepKey: `run_${crypto.randomUUID()}:save`, stepStarts: 1, connections: { clickhouse: { ...server.conn, ...conn } }, ...over,
});
const count = (table: string) => Number(server.sql(`SELECT count() FROM ${table}`));
async function failure(p: Promise<unknown>, contract: { errors: string[] } = queryContract) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string; retryAfterMs?: number };
}

describe("clickhouse/query@1", () => {
  test("values keep their exact form", async () => {
    const sql = "SELECT toUInt64(18446744073709551615) AS big, toDecimal64('1234.50', 2) AS price, toInt32(7) AS n, [1, 2] AS list, map('a', 1) AS m, NULL AS nothing, true AS yes";
    expect(await query({ sql }, ctx())).toEqual({
      rows: [{ big: "18446744073709551615", price: "1234.5", n: 7, list: [1, 2], m: { a: 1 }, nothing: null, yes: true }], truncated: false,
    });
  });

  test("every kind of parameter arrives as it was given, and is never read as SQL", async () => {
    const nasty = "a\tb\\c'd\n\r\"é\0'; DROP TABLE plain; --";
    const sql = `SELECT {s:String} AS s, {n:Int64} AS n, {f:Float64} AS f, {b:Bool} AS b, {none:Nullable(String)} AS none,
      {list:Array(String)} AS list, {ids:Array(UInt32)} AS ids, {m:Map(String, String)} AS m, {day:Date} AS day, {deep:Array(Array(Nullable(UInt8)))} AS deep`;
    const params = { s: nasty, n: -5, f: 1.5, b: true, none: null, list: [nasty, ""], ids: [1, 2], m: { [nasty]: nasty }, day: "2026-12-24", deep: [[1, null], []] };
    expect((await query({ sql, params }, ctx())).rows).toEqual([{ ...params, n: "-5" }]);
    expect((await query({ sql: "SELECT {s:String} AS s", params: { s: "\\N" } }, ctx())).rows).toEqual([{ s: "\\N" }]);
    expect((await query({ sql: "SELECT count() AS c FROM {t:Identifier}", params: { t: "plain" } }, ctx())).rows).toEqual([{ c: "0" }]);
  });

  test("maxRows cuts a large result; one of exactly that size is whole", async () => {
    const sql = "SELECT toUInt32(number) AS n FROM numbers(200000) ORDER BY n";
    expect(await query({ sql, maxRows: 2 }, ctx())).toEqual({ rows: [{ n: 0 }, { n: 1 }], truncated: true });
    expect(await query({ sql: "SELECT toUInt32(number) AS n FROM numbers(2)", maxRows: 2 }, ctx())).toEqual({ rows: [{ n: 0 }, { n: 1 }], truncated: false });
    expect((await query({ sql, maxRows: 100000 }, ctx())).rows).toHaveLength(100000);
  });

  test("nothing that writes gets through", async () => {
    for (const sql of ["INSERT INTO plain (id) VALUES (1)", "DROP TABLE plain", "TRUNCATE TABLE plain", "SELECT 1 SETTINGS readonly = 0", "SELECT 1; DROP TABLE plain"])
      expect((await failure(query({ sql }, ctx()))).code).toBeOneOf(["invalid_input", "forbidden"]);
    expect(count("plain")).toBe(0);
  });

  test("SHOW, EXPLAIN and no rows", async () => {
    expect((await query({ sql: "SHOW TABLES LIKE 'plain'" }, ctx())).rows).toEqual([{ name: "plain" }]);
    expect((await query({ sql: "EXPLAIN SELECT 1" }, ctx())).rows.length).toBeGreaterThan(0);
    expect(await query({ sql: "SELECT * FROM plain" }, ctx())).toEqual({ rows: [], truncated: false });
    expect((await failure(query({ sql: "SELECT 1 FORMAT CSV" }, ctx()))).message).toContain("FORMAT");
  });

  test("its refusals, each with its code and ClickHouse's words", async () => {
    const code = async (sql: string, conn: object = {}, more: object = {}) => (await failure(query({ sql, ...more }, ctx({}, conn)))).code;
    expect(await code("SELEC 1")).toBe("invalid_input");
    expect(await code("SELECT nope FROM plain")).toBe("invalid_input");
    expect(await code("SELECT {a:UInt8}")).toBe("invalid_input");
    expect(await code("SELECT {a:UInt8}", {}, { params: { a: "x" } })).toBe("invalid_input");
    expect(await code("SELECT * FROM nope")).toBe("not_found");
    expect(await code("SELECT 1", { database: "nope" })).toBe("not_found");
    expect(await code("SELECT 1", { password: "fake-wrong" })).toBe("unauthorized");
    expect(await code("SELECT * FROM keyed", { user: "reader", password: "fake-reader" })).toBe("forbidden");
    expect(await code("SELECT sum(sipHash64(number)) FROM numbers(1000000000000)", {}, { timeoutSeconds: 1 })).toBe("timeout");
    expect(await code("SELECT groupArray(number) FROM numbers(10000000) SETTINGS max_memory_usage = 1000000")).toBe("provider_rejected");
    expect((await failure(query({ sql: "SELECT * FROM nope" }, ctx()))).message).toContain("nope");
  });

  test("a reader needs only SELECT; a user locked in readonly = 1 cannot take the node's settings", async () => {
    expect((await query({ sql: "SELECT count() AS c FROM plain" }, ctx({}, { user: "reader", password: "fake-reader" }))).rows).toEqual([{ c: "0" }]);
    expect((await failure(query({ sql: "SELECT 1" }, ctx({}, { user: "locked", password: "fake-locked" })))).code).toBe("forbidden");
  });
});

describe("clickhouse/insert@1", () => {
  const rows = [{ id: 1, page: "/ação\n\"x\"", at: "2026-12-24T12:00:00-03:00" }, { id: 2, page: "/b" }];

  test("rows go in by column, an ISO date as the moment it names", async () => {
    expect(await insert({ table: "app.plain", rows }, ctx())).toEqual({ status: "inserted", rows: 2 });
    expect((await query({ sql: "SELECT page, at FROM plain ORDER BY id" }, ctx())).rows).toEqual([
      { page: "/ação\n\"x\"", at: "2026-12-24 15:00:00" }, { page: "/b", at: "1970-01-01 00:00:00" },
    ]);
  });

  test("50,000 rows in one call", async () => {
    await insert({ table: "plain", rows: Array.from({ length: 50_000 }, (_, id) => ({ id, page: "/" })) }, ctx());
    expect(count("plain")).toBe(50_000);
  });

  test("a repeated step inserts once in a table that keeps tokens, its materialized view included", async () => {
    const same = ctx();
    const all = rows.map(({ id, page }) => ({ id, page }));
    expect(await insert({ table: "keyed", rows: all }, same)).toEqual({ status: "inserted", rows: 2 });
    expect(await insert({ table: "keyed", rows: all }, { ...same, stepStarts: 2 })).toEqual({ status: "inserted", rows: 2 });
    expect(count("keyed")).toBe(2);
    expect(Number(server.sql("SELECT sum(n) FROM per_page"))).toBe(2);
    // Another step with the same rows is another insert.
    await insert({ table: "keyed", rows: all }, ctx());
    expect(count("keyed")).toBe(4);
  });

  test("a repeated step whose first start never arrived does insert there", async () => {
    await insert({ table: "app.keyed", rows: [{ id: 9 }] }, ctx({ stepStarts: 2 }));
    expect(count("keyed")).toBe(1);
  });

  test("in any other table a repeated step sends nothing: maybe_inserted", async () => {
    expect(await insert({ table: "plain", rows }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_inserted", rows: 2 });
    expect(count("plain")).toBe(0);
  });

  test("a wrong row is refused and nothing is written", async () => {
    for (const row of [{ id: 3, pgae: "/typo" }, { id: "x" }])
      expect((await failure(insert({ table: "plain", rows: [{ id: 1 }, row as any] }, ctx()), insertContract)).code).toBe("invalid_input");
    expect(count("plain")).toBe(0);
    const e = await failure(insert({ table: "split", rows: Array.from({ length: 200 }, (_, id) => ({ id })) }, ctx()), insertContract);
    expect(e.code).toBe("invalid_input");
    expect((await failure(insert({ table: "nope", rows: [{ id: 1 }] }, ctx()), insertContract)).code).toBe("not_found");
    expect((await failure(insert({ table: "plain", rows }, ctx({}, { user: "reader", password: "fake-reader" })), insertContract)).code).toBe("forbidden");
  });
});

describe("clickhouse/execute@1", () => {
  test("INSERT .. SELECT, an ALTER that has ended, DELETE", async () => {
    expect(await execute({ sql: "INSERT INTO plain SELECT number, 'x', now() FROM numbers({n:UInt64})", params: { n: 10 } }, ctx())).toEqual({ status: "done", writtenRows: 10 });
    await execute({ sql: "ALTER TABLE plain UPDATE page = {p:String} WHERE id < 5", params: { p: "y" } }, ctx());
    expect(count("plain WHERE page = 'y'")).toBe(5);
    await execute({ sql: "DELETE FROM plain WHERE id IN {ids:Array(UInt64)}", params: { ids: [1, 2] } }, ctx());
    expect(count("plain")).toBe(8);
  });

  test("a step that has started before does nothing, unless the statement is repeatable", async () => {
    const sql = "INSERT INTO plain (id) SELECT 1";
    expect(await execute({ sql }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_done" });
    expect(count("plain")).toBe(0);
    const create = "CREATE TABLE IF NOT EXISTS plain (id UInt64) ENGINE = Memory";
    expect(await execute({ sql: create, repeatable: true }, ctx({ stepStarts: 2 }))).toMatchObject({ status: "done" });
    expect((await failure(execute({ sql: create.replace("IF NOT EXISTS ", "") }, ctx()), executeContract)).code).toBe("conflict");
  });
});

// What a real server cannot be told to do: a load balancer's answers, a busy server, an outage.
describe("outages", () => {
  const fake = startFakeHttp(() => Response.json({ data: [] }));
  afterAll(() => fake.stop());
  beforeEach(() => fake.reset());
  const NODES: [string, (input: any, ctx: any) => Promise<unknown>, object, { errors: string[] }, string][] = [
    ["query", query, { sql: "SELECT 1" }, queryContract, ""],
    ["insert", insert, { table: "t", rows: [{ id: 1 }] }, insertContract, "may have been inserted"],
    ["execute", execute, { sql: "DROP TABLE t" }, executeContract, "may have run"],
  ];
  const at = () => ctx({}, { url: fake.url });

  test.each(NODES)("%s", async (_, run, input, contract, lost) => {
    const says = async (exception: number, message: string) => {
      fake.script({ path: "/", status: 500, headers: { "x-clickhouse-exception-code": String(exception), "content-type": "text/plain" }, body: `Code: ${exception}. DB::Exception: ${message}` });
      return failure(run(input, at()), contract);
    };
    expect((await says(202, "Too many simultaneous queries")).code).toBe("rate_limited");
    expect((await says(201, "Quota exceeded")).code).toBe("quota_exceeded");
    expect((await says(252, "Too many parts (3000). Merges are processing significantly slower than inserts")).code).toBe("upstream_unavailable");
    expect((await says(999, "Coordination error")).message).toContain(lost);
    expect((await says(241, "(total) memory limit exceeded")).code).toBe("upstream_unavailable");
    fake.script({ path: "/", status: 503 });
    expect((await failure(run(input, at()), contract)).code).toBe("upstream_unavailable");
    fake.script({ path: "/", status: 429, headers: { "retry-after": "30" } });
    expect(await failure(run(input, at()), contract)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
    fake.script({ path: "/", drop: true, times: 3 });
    expect((await failure(run(input, at()), contract)).code).toBe("upstream_unavailable");
    fake.reset();
    const e: any = await run(input, ctx({ connections: { clickhouse: {} } })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
