// The sqlserver nodes against a real SQL Server 2022 in Docker (fake/server.ts): one test per promised behaviour.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { PASSWORD, startSqlserver } from "../fake/server";
import executeContract from "../nodes/v1/sqlserver/execute/execute.contract.json";
import queryContract from "../nodes/v1/sqlserver/query/query.contract.json";
import execute from "../nodes/v1/sqlserver/execute/execute";
import query from "../nodes/v1/sqlserver/query/query";

let server: Awaited<ReturnType<typeof startSqlserver>>;
beforeAll(async () => {
  server = await startSqlserver();
  await server.run(`
    CREATE TABLE blok_once (step_key CHAR(64) PRIMARY KEY, result NVARCHAR(MAX) NOT NULL, created_at DATETIME2 DEFAULT SYSUTCDATETIME());
    CREATE TABLE t (id INT IDENTITY PRIMARY KEY, n INT UNIQUE, price DECIMAL(10,2), big BIGINT, ok BIT, at DATETIME2, day DATE, clock TIME, raw_bytes VARBINARY(9));
    CREATE LOGIN reader WITH PASSWORD = 'Fake-Pw-1x'; CREATE USER reader FOR LOGIN reader;`);
}, 120_000);
afterAll(() => server?.stop());
beforeEach(async () => void (await server.run("DELETE FROM t; DELETE FROM blok_once;")));

const ctx = (over: object = {}, conn: object = {}) => ({
  runId: "run_1", stepKey: "run_1:save", attempt: 1, stepStarts: 1, connections: { sqlserver: { ...server.conn, ...conn } }, ...over,
});
const count = async () => (await server.run("SELECT COUNT(*) AS c FROM t")).recordset[0].c;
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}
const killSoon = async (mark: string) => {
  await Bun.sleep(500);
  const found = await server.run(`SELECT r.session_id AS id FROM sys.dm_exec_requests r CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t WHERE t.text LIKE '%${mark}%' AND r.session_id <> @@SPID`);
  await server.run(`KILL ${found.recordset[0].id}`);
};

describe("sqlserver/query@1", () => {
  test("typed values and named parameters", async () => {
    await server.run("INSERT INTO t VALUES (1, 12.5, 9007199254740993, 1, '2026-01-02T03:04:05', '2026-01-02', '10:20:30', 0x6869)");
    const out = await query({ sql: "SELECT n, price, big, ok, at, day, clock, raw_bytes FROM t WHERE n = @n AND ok = @ok", params: { n: 1, ok: true } }, ctx());
    expect(out).toEqual({
      rows: [{ n: 1, price: 12.5, big: "9007199254740993", ok: true, at: "2026-01-02T03:04:05.000Z", day: "2026-01-02", clock: "10:20:30.000", raw_bytes: "aGk=" }],
      truncated: false,
    });
    const list = await query({ sql: "SELECT value FROM OPENJSON(@ids)", params: { ids: [4, 5] } }, ctx());
    expect(list.rows).toEqual([{ value: "4" }, { value: "5" }]);
  });

  test("maxRows stops a large result, and the pool still answers", async () => {
    const sql = "SELECT TOP 5000 ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS a FROM sys.all_columns";
    const out = await query({ sql, maxRows: 2 }, ctx());
    expect(out).toEqual({ rows: [{ a: "1" }, { a: "2" }], truncated: true });
    expect(await Promise.all(Array.from({ length: 30 }, (_, i) => query({ sql: "SELECT @i AS i", params: { i } }, ctx())))).toHaveLength(30);
  });

  test("a statement that writes leaves nothing behind", async () => {
    await query({ sql: "INSERT INTO t (n) VALUES (5); SELECT * FROM t" }, ctx());
    await query({ sql: "DROP TABLE t" }, ctx());
    expect(await count()).toBe(0);
    expect((await failure(query({ sql: "DELETE FROM t; COMMIT" }, ctx()), queryContract)).code).toBe("invalid_input");
  });

  test("the server's refusals become common codes", async () => {
    const code = async (sql: string, conn = {}, params = {}) => (await failure(query({ sql, params }, ctx({}, conn)), queryContract)).code;
    expect(await code("SELECT nothing FROM t")).toBe("invalid_input");
    expect(await code("SELECT FROM WHERE")).toBe("invalid_input");
    expect(await code("SELECT 1", {}, { "n; DROP": 1 })).toBe("invalid_input");
    expect(await code("SELECT * FROM nope")).toBe("not_found");
    expect(await code("THROW 50001, 'closed on Sundays', 1")).toBe("provider_rejected");
    expect(await code("SELECT 1", { password: "wrong-one" })).toBe("unauthorized");
    expect(await code("SELECT * FROM t", { user: "reader", password: "Fake-Pw-1x" })).toBe("forbidden");
    expect(await code("SELECT 1", { port: 9 })).toBe("upstream_unavailable");
  });

  test("a slow statement stops with timeout, and a killed session is upstream_unavailable", async () => {
    expect((await failure(query({ sql: "WAITFOR DELAY '00:00:05'", timeoutMs: 300 }, ctx()), queryContract)).code).toBe("timeout");
    const slow = failure(query({ sql: "/* kill-q */ WAITFOR DELAY '00:00:08'" }, ctx()), queryContract);
    await killSoon("kill-q");
    expect((await slow).code).toBe("upstream_unavailable");
    expect((await query({ sql: "SELECT 1 AS one" }, ctx())).rows).toEqual([{ one: 1 }]);
  });

  test("a certificate nobody vouches for is a configuration error", async () => {
    const e: any = await query({ sql: "SELECT 1" }, ctx({}, { tls: "verify" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).toContain("tls to no-verify");
  });
});

describe("sqlserver/execute@1", () => {
  test("writes and answers the OUTPUT rows", async () => {
    const out = await execute({ sql: "INSERT INTO t (n) OUTPUT inserted.n VALUES (@a), (@b)", params: { a: 1, b: 2 } }, ctx());
    expect(out).toEqual({ status: "applied", affectedRows: 2, rows: [{ n: 1 }, { n: 2 }] });
    expect(await count()).toBe(2);
  });

  test("a later start changes nothing and says maybe_applied", async () => {
    expect(await execute({ sql: "INSERT INTO t (n) VALUES (1)" }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_applied" });
    expect(await count()).toBe(0);
  });

  test("once: a repeated step answers what the first did, even two starts at the same time", async () => {
    const step = { sql: "INSERT INTO t (n) OUTPUT inserted.n VALUES (@n)", params: { n: 1 }, once: true };
    const first = await execute(step, ctx());
    expect(first.rows).toEqual([{ n: 1 }]);
    expect(await execute(step, ctx({ stepStarts: 2 }))).toEqual(first);
    const other = { ...step, params: { n: 2 } };
    const key = { stepKey: "run_2:save" };
    const both = await Promise.all([execute(other, ctx(key)), execute(other, ctx({ ...key, stepStarts: 2 }))]);
    expect(both[0]).toEqual(both[1]);
    expect(await count()).toBe(2);
  });

  test("a batch that fails half way leaves nothing, and keeps no key", async () => {
    const step = { sql: "INSERT INTO t (n) VALUES (1); INSERT INTO t (n) VALUES (1)", once: true };
    expect((await failure(execute(step, ctx()), executeContract)).code).toBe("conflict");
    expect(await count()).toBe(0);
    expect((await server.run("SELECT COUNT(*) AS c FROM blok_once")).recordset[0].c).toBe(0);
  });

  test("expectRows rolls back with conflict; a commit of its own is refused", async () => {
    await server.run("INSERT INTO t (n) VALUES (1), (2)");
    expect((await failure(execute({ sql: "DELETE FROM t", expectRows: 1 }, ctx()), executeContract)).code).toBe("conflict");
    expect((await failure(execute({ sql: "DELETE FROM t; COMMIT" }, ctx()), executeContract)).code).toBe("invalid_input");
    expect(await count()).toBe(2);
  });

  test("no connection, or one killed before the commit: sqlserver_not_applied, and nothing changed", async () => {
    expect((await failure(execute({ sql: "DELETE FROM t" }, ctx({}, { port: 9 })), executeContract)).code).toBe("sqlserver_not_applied");
    const write = failure(execute({ sql: "/* kill-w */ INSERT INTO t (n) VALUES (1); WAITFOR DELAY '00:00:08'" }, ctx()), executeContract);
    await killSoon("kill-w");
    expect((await write).code).toBe("sqlserver_not_applied");
    expect(await count()).toBe(0);
    expect(executeContract.nothingDone).toEqual(["sqlserver_not_applied"]);
  });
});
