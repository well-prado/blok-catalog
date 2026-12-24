// The mysql nodes against a real mysql:8.4 in Docker (fake/server.ts): one test per behaviour the contracts promise.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { PASSWORD, startMysql } from "../fake/server";
import executeContract from "../nodes/v1/mysql/execute/execute.contract.json";
import queryContract from "../nodes/v1/mysql/query/query.contract.json";
import execute from "../nodes/v1/mysql/execute/execute";
import query from "../nodes/v1/mysql/query/query";

let server: Awaited<ReturnType<typeof startMysql>>;
beforeAll(async () => {
  server = await startMysql();
  await server.admin.query(`
    CREATE TABLE blok_once (step_key CHAR(64) PRIMARY KEY, result TEXT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE t (id BIGINT AUTO_INCREMENT PRIMARY KEY, n INT UNIQUE, price DECIMAL(10,2), big BIGINT, doc JSON, at DATETIME, day DATE, raw_bytes BLOB);
    CREATE TABLE child (t_id BIGINT, FOREIGN KEY (t_id) REFERENCES t(id));
    CREATE PROCEDURE refuse() SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'closed on Sundays';
    CREATE USER reader IDENTIFIED BY 'fake-reader'; GRANT SELECT ON app.t TO reader;`);
}, 90_000);
afterAll(() => server?.stop());
beforeEach(async () => void (await server.admin.query("DELETE FROM child; DELETE FROM t; DELETE FROM blok_once;")));

const ctx = (over: object = {}, conn: object = {}) => ({
  runId: "run_1", stepKey: "run_1:save", attempt: 1, stepStarts: 1, connections: { mysql: { ...server.conn, ...conn } }, ...over,
});
const count = async () => ((await server.admin.query("SELECT COUNT(*) AS c FROM t")) as any)[0][0].c;
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}

describe("mysql/query@1", () => {
  test("values keep their exact form", async () => {
    await server.admin.query(`INSERT INTO t VALUES (7, 1, 1234.50, 9007199254740993, '{"a":[1]}', '2026-01-02 03:04:05', '2026-01-02', 'hi')`);
    const { rows } = await query({ sql: "SELECT * FROM t WHERE n = ? AND day = ? LIMIT ?", params: [1, "2026-01-02", 5] }, ctx());
    expect(rows).toEqual([{ id: 7, n: 1, price: "1234.50", big: "9007199254740993", doc: { a: [1] }, at: "2026-01-02 03:04:05", day: "2026-01-02", raw_bytes: "aGk=" }]);
  });

  test("a list is sent as JSON; a value is never read as SQL", async () => {
    await server.admin.query("INSERT INTO t (n) VALUES (1), (2), (3)");
    const some = await query({ sql: "SELECT n FROM t WHERE n MEMBER OF (CAST(? AS JSON)) ORDER BY n", params: [[1, 3]] }, ctx());
    expect(some.rows).toEqual([{ n: 1 }, { n: 3 }]);
    expect((await query({ sql: "SELECT ? AS v", params: ["'; DROP TABLE t; --"] }, ctx())).rows).toEqual([{ v: "'; DROP TABLE t; --" }]);
  });

  test("maxRows stops a large result, and the pool still answers", async () => {
    const sql = "WITH RECURSIVE x AS (SELECT 1 AS a UNION ALL SELECT a + 1 FROM x WHERE a < 1000) SELECT a FROM x";
    expect(await query({ sql, maxRows: 2 }, ctx())).toEqual({ rows: [{ a: 1 }, { a: 2 }], truncated: true });
    expect(await query({ sql, maxRows: 1000 }, ctx())).toMatchObject({ truncated: false });
    expect(await Promise.all(Array.from({ length: 30 }, (_, i) => query({ sql: "SELECT ? AS i", params: [i] }, ctx())))).toHaveLength(30);
  });

  test("nothing that writes gets through, DDL included", async () => {
    for (const sql of ["DROP TABLE t", "/* c */ -- d\n INSERT INTO t (n) VALUES (1)", "SET GLOBAL max_connections = 5", "/*!50000 TRUNCATE */ t", "(DELETE FROM t)"])
      expect((await failure(query({ sql }, ctx()), queryContract)).code).toBe("invalid_input");
    // CTE syntax can lead a write: the READ ONLY transaction refuses it.
    await server.admin.query("INSERT INTO t (n) VALUES (1)");
    const e = await failure(query({ sql: "WITH x AS (SELECT 1 AS n) DELETE FROM t WHERE n IN (SELECT n FROM x)" }, ctx()), queryContract);
    expect(e.message).toContain("READ ONLY");
    expect(await count()).toBe(1);
  });

  test("the server's refusals become common codes", async () => {
    const reader = { user: "reader", password: "fake-reader" };
    const code = async (sql: string, conn = {}) => (await failure(query({ sql }, ctx({}, conn)), queryContract)).code;
    expect(await code("SELEC 1")).toBe("invalid_input");
    expect(await code("SELECT nothing FROM t")).toBe("invalid_input");
    expect(await code("SELECT 1 AS a; SELECT 2")).toBe("invalid_input");
    expect(await code("SELECT * FROM nope")).toBe("not_found");
    expect(await code("SELECT 1", { password: "wrong-one" })).toBe("unauthorized");
    expect(await code("SELECT * FROM blok_once", reader)).toBe("forbidden");
    expect(await code("SELECT 1", { port: 9 })).toBe("upstream_unavailable");
  });

  test("a slow statement stops with timeout, and a killed one is upstream_unavailable", async () => {
    expect((await failure(query({ sql: "SELECT SLEEP(5)", timeoutMs: 200 }, ctx()), queryContract)).code).toBe("timeout");
    const slow = failure(query({ sql: "SELECT SLEEP(4.5)" }, ctx()), queryContract);
    await Bun.sleep(300);
    const [list] = (await server.admin.query("SELECT id FROM information_schema.processlist WHERE info LIKE '%SLEEP(4.5)%' AND id <> CONNECTION_ID()")) as any;
    await server.admin.query(`KILL ${list[0].id}`);
    expect((await slow).code).toBe("upstream_unavailable");
  });

  test("a certificate nobody vouches for is a configuration error; tls off signs in too", async () => {
    const e: any = await query({ sql: "SELECT 1" }, ctx({}, { tls: "verify" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).toContain("ca");
    const ca = server.exec("cat", "/var/lib/mysql/ca.pem").replaceAll("\n", "\\n");
    const named: any = await query({ sql: "SELECT 1 AS one" }, ctx({}, { tls: "verify", ca })).catch((e) => e);
    // The certificate MySQL makes for itself carries no host name, so even with its CA only the name can be refused.
    if (named instanceof Error) expect(named.message).not.toContain("self signed");
    expect((await query({ sql: "SELECT 1 AS one" }, ctx({}, { tls: "off" }))).rows).toEqual([{ one: 1 }]);
  });
});

describe("mysql/execute@1", () => {
  test("inserts and answers the id; an update counts the rows it matches", async () => {
    const out = await execute({ sql: "INSERT INTO t (n, price) VALUES (?, ?)", params: [1, 9.5] }, ctx());
    expect(out).toEqual({ status: "applied", affectedRows: 1, insertId: expect.stringMatching(/^\d+$/) as any });
    expect(await execute({ sql: "UPDATE t SET n = 1 WHERE n = 1" }, ctx())).toEqual({ status: "applied", affectedRows: 1 });
  });

  test("a later start changes nothing and says maybe_applied", async () => {
    expect(await execute({ sql: "INSERT INTO t (n) VALUES (1)" }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_applied" });
    expect(await count()).toBe(0);
  });

  test("once: a repeated step answers what the first did, even two starts at the same time", async () => {
    const step = { sql: "INSERT INTO t (price) VALUES (1)", once: true };
    const first = await execute(step, ctx());
    expect(await execute(step, ctx({ stepStarts: 2 }))).toEqual(first);
    expect(await count()).toBe(1);
    const key = { stepKey: "run_2:save" };
    const both = await Promise.all([execute(step, ctx(key)), execute(step, ctx({ ...key, stepStarts: 2 }))]);
    expect(both[0]).toEqual(both[1]);
    expect(await count()).toBe(2);
  });

  test("once: a write that failed keeps no key, so the retry writes", async () => {
    await server.admin.query("INSERT INTO t (n) VALUES (1)");
    const step = { sql: "INSERT INTO t (n) VALUES (1)", once: true };
    expect((await failure(execute(step, ctx()), executeContract)).code).toBe("conflict");
    await server.admin.query("DELETE FROM t");
    expect(await execute(step, ctx({ stepStarts: 2 }))).toMatchObject({ status: "applied" });
    expect(await count()).toBe(1);
  });

  test("expectRows rolls back with conflict", async () => {
    await server.admin.query("INSERT INTO t (n) VALUES (1), (2)");
    expect((await failure(execute({ sql: "DELETE FROM t", expectRows: 1 }, ctx()), executeContract)).code).toBe("conflict");
    expect(await count()).toBe(2);
  });

  test("refusals: a taken key, a missing parent, a trigger's own words, once with DDL", async () => {
    const code = async (sql: string, more = {}) => (await failure(execute({ sql, ...more }, ctx()), executeContract)).code;
    await server.admin.query("INSERT INTO t (n) VALUES (1)");
    expect(await code("INSERT INTO t (n) VALUES (1)")).toBe("conflict");
    expect(await code("INSERT INTO child VALUES (999)")).toBe("conflict");
    expect(await code("INSERT INTO t (n) VALUES ('abc')")).toBe("invalid_input");
    expect(await code("CREATE TABLE zz (a INT)", { once: true })).toBe("invalid_input");
    expect(await failure(execute({ sql: "CALL refuse()" }, ctx()), executeContract)).toMatchObject({ code: "provider_rejected", message: "closed on Sundays" });
  });

  test("nothing reached the server: mysql_not_applied, which the contract says did nothing", async () => {
    expect((await failure(execute({ sql: "DELETE FROM t" }, ctx({}, { port: 9 })), executeContract)).code).toBe("mysql_not_applied");
    expect(executeContract.nothingDone).toEqual(["mysql_not_applied"]);
  });

  test("a connection killed before the commit: mysql_not_applied, and nothing changed", async () => {
    const write = failure(execute({ sql: "INSERT INTO t (n) SELECT SLEEP(3.5)" }, ctx()), executeContract);
    await Bun.sleep(400);
    const [list] = (await server.admin.query("SELECT id FROM information_schema.processlist WHERE info LIKE '%SLEEP(3.5)%' AND id <> CONNECTION_ID()")) as any;
    await server.admin.query(`KILL ${list[0].id}`);
    expect((await write).code).toBe("mysql_not_applied");
    expect(await count()).toBe(0);
  });

  test("a timeout leaves nothing behind", async () => {
    expect((await failure(execute({ sql: "INSERT INTO t (n) SELECT SLEEP(2)", timeoutMs: 200 }, ctx()), executeContract)).code).toBe("timeout");
    await Bun.sleep(2200);
    expect(await count()).toBe(0);
  });
});
