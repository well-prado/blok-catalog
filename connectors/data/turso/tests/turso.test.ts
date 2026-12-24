// The turso nodes against the fake libSQL server (real SQLite behind Hrana over HTTP): one test per behaviour the
// contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeTurso } from "../fake/server";
import executeContract from "../nodes/v1/turso/execute/execute.contract.json";
import batchContract from "../nodes/v1/turso/batch/batch.contract.json";
import execute from "../nodes/v1/turso/execute/execute";
import batch from "../nodes/v1/turso/batch/batch";
import { baseUrl, fromHrana, toHrana } from "../nodes/v1/turso/lib/client";

const fake = startFakeTurso();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.db.run("DROP TABLE IF EXISTS notes");
  fake.db.run("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL UNIQUE, score REAL, big INTEGER)");
});

const conn = (over: Record<string, unknown> = {}) => ({ turso: { url: "libsql://db-org.turso.io", apiBase: fake.url, authToken: FAKE_TOKEN, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:sql", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(schema: any, out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required) expect(out).toHaveProperty(k);
}

test("rate_limited and upstream_unavailable are retryable; timeout is not (a write may have landed)", () => {
  for (const c of [executeContract, batchContract]) {
    expect(c.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
    expect(c.errors).toContain("timeout");
  }
});

describe("the connection", () => {
  test("libsql:// becomes https://; https:// and http:// stay; apiBase wins", () => {
    expect(baseUrl({ url: "libsql://db-org.turso.io" })).toBe("https://db-org.turso.io");
    expect(baseUrl({ url: "https://db-org.turso.io/" })).toBe("https://db-org.turso.io");
    expect(baseUrl({ url: "http://127.0.0.1:8080" })).toBe("http://127.0.0.1:8080");
    expect(baseUrl({ url: "libsql://x", apiBase: "http://127.0.0.1:1" })).toBe("http://127.0.0.1:1");
  });

  test("values: integers as strings, floats as numbers, booleans as 1/0; big integers come back as strings", () => {
    expect(toHrana(42)).toEqual({ type: "integer", value: "42" });
    expect(toHrana(1.5)).toEqual({ type: "float", value: 1.5 });
    expect(toHrana(true)).toEqual({ type: "integer", value: "1" });
    expect(toHrana(null)).toEqual({ type: "null" });
    expect(fromHrana({ type: "integer", value: "9007199254740993" })).toBe("9007199254740993");
    expect(fromHrana({ type: "blob", base64: "AQI=" })).toBe("AQI=");
  });
});

describe("turso/execute@1", () => {
  test("an INSERT with positional args posts one execute and a close, with the bearer token", async () => {
    const out = await execute({ sql: "INSERT INTO notes (body, score) VALUES (?, ?)", args: ["hi", 2.5] }, ctx());
    expect(out).toEqual({ columns: [], rows: [], rowsAffected: 1, lastInsertRowid: "1" });
    fitsContract(executeContract.output, out);
    const req = fake.requests[0]!;
    expect(req).toMatchObject({ method: "POST", path: "/v2/pipeline" });
    expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(req.body.requests).toEqual([
      { type: "execute", stmt: { sql: "INSERT INTO notes (body, score) VALUES (?, ?)", want_rows: true, args: [{ type: "text", value: "hi" }, { type: "float", value: 2.5 }] } },
      { type: "close" },
    ]);
  });

  test("a SELECT with named args answers rows as objects with SQLite's types", async () => {
    fake.db.run("INSERT INTO notes (body, score, big) VALUES ('a', 1.25, 9007199254740993), ('b', NULL, 7)");
    const out = await execute({ sql: "SELECT id, body, score, big FROM notes WHERE body IN (:x, @y) ORDER BY id", args: { x: "a", "@y": "b" } }, ctx());
    expect(out).toEqual({
      columns: ["id", "body", "score", "big"],
      rows: [
        { id: 1, body: "a", score: 1.25, big: "9007199254740993" },
        { id: 2, body: "b", score: null, big: 7 },
      ],
      rowsAffected: 0,
    });
    expect(fake.requests[0]!.body.requests[0].stmt.named_args.map((a: any) => a.name)).toEqual([":x", "@y"]);
  });

  test("an UPDATE answers the rows it changed", async () => {
    fake.db.run("INSERT INTO notes (body) VALUES ('a'), ('b'), ('c')");
    const out = await execute({ sql: "UPDATE notes SET score = 1 WHERE id > ?", args: [1] }, ctx());
    expect(out.rowsAffected).toBe(2);
  });

  test("a SQL error is invalid_input in SQLite's words", async () => {
    const e = await failure(executeContract, execute({ sql: "SELEC nonsense" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("syntax error");
  });

  test("a constraint violation is conflict", async () => {
    await execute({ sql: "INSERT INTO notes (body) VALUES ('same')" }, ctx());
    const e = await failure(executeContract, execute({ sql: "INSERT INTO notes (body) VALUES ('same')" }, ctx()));
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("UNIQUE");
  });

  test("an argument that is not a scalar is invalid_input, nothing sent", async () => {
    expect((await failure(executeContract, execute({ sql: "SELECT ?", args: [{ a: 1 }] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("turso/batch@1", () => {
  test("every statement runs in one transaction: BEGIN, each on the one before, COMMIT, ROLLBACK on failure", async () => {
    const out = await batch(
      {
        statements: [
          { sql: "INSERT INTO notes (body) VALUES (?)", args: ["one"] },
          { sql: "INSERT INTO notes (body) VALUES (:b)", args: { b: "two" } },
          { sql: "SELECT count(*) AS n FROM notes" },
        ],
      },
      ctx(),
    );
    expect(out.results).toEqual([
      { columns: [], rows: [], rowsAffected: 1, lastInsertRowid: "1" },
      { columns: [], rows: [], rowsAffected: 1, lastInsertRowid: "2" },
      { columns: ["n"], rows: [{ n: 2 }], rowsAffected: 0 },
    ]);
    fitsContract(batchContract.output, out);
    const steps = fake.requests[0]!.body.requests[0].batch.steps;
    expect(steps.map((s: any) => s.stmt.sql)).toEqual(["BEGIN", "INSERT INTO notes (body) VALUES (?)", "INSERT INTO notes (body) VALUES (:b)", "SELECT count(*) AS n FROM notes", "COMMIT", "ROLLBACK"]);
    expect(steps[4].condition).toEqual({ type: "ok", step: 3 });
    expect(steps[5].condition).toEqual({ type: "not", cond: { type: "ok", step: 4 } });
  });

  test("a failing statement rolls back the ones before it and names its index", async () => {
    const e = await failure(
      batchContract,
      batch({ statements: [{ sql: "INSERT INTO notes (body) VALUES ('kept?')" }, { sql: "INSERT INTO nope VALUES (1)" }] }, ctx()),
    );
    expect(e.code).toBe("invalid_input");
    expect(e.message).toStartWith("statement 1: ");
    expect(fake.db.query("SELECT count(*) AS n FROM notes").get()).toEqual({ n: 0n });
  });

  test("a constraint violation inside the batch is conflict, and nothing lands", async () => {
    const e = await failure(
      batchContract,
      batch({ statements: [{ sql: "INSERT INTO notes (body) VALUES ('x')" }, { sql: "INSERT INTO notes (body) VALUES ('x')" }] }, ctx()),
    );
    expect(e.code).toBe("conflict");
    expect(fake.db.query("SELECT count(*) AS n FROM notes").get()).toEqual({ n: 0n });
  });

  test("an empty list is invalid_input, nothing sent", async () => {
    expect((await failure(batchContract, batch({ statements: [] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["execute", executeContract, (c: any) => execute({ sql: "SELECT 1" }, c)],
    ["batch", batchContract, (c: any) => batch({ statements: [{ sql: "SELECT 1" }] }, c)],
  ] as const;

  for (const [name, contract, call] of calls) {
    describe(name, () => {
      test("no authToken: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ authToken: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("a wrong token (401): unauthorized, and the message does not carry it", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ authToken: "wrong-token-123" }) })));
        expect(e.code).toBe("unauthorized");
        expect(e.message).not.toContain("wrong-token-123");
      });
      test("a token that is no JWT (400, as the real Turso answers): unauthorized", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ authToken: "not-a-jwt" }) })))).code).toBe("unauthorized");
      });
      test("403: forbidden", async () => {
        fake.script({ path: "/v2/pipeline", status: 403, body: { message: "read-only token" } });
        expect((await failure(contract, call(ctx()))).code).toBe("forbidden");
      });
      test("404 (no such database): not_found", async () => {
        fake.script({ path: "/v2/pipeline", status: 404, body: { message: "Namespace not found" } });
        expect((await failure(contract, call(ctx()))).code).toBe("not_found");
      });
      test("a blocked database (over the plan): quota_exceeded", async () => {
        fake.script({ path: "/v2/pipeline", body: { baton: null, results: [{ type: "error", error: { message: "Writes are blocked", code: "BLOCKED" } }] } });
        expect((await failure(contract, call(ctx()))).code).toBe("quota_exceeded");
      });
      test("429: rate_limited", async () => {
        fake.script({ path: "/v2/pipeline", status: 429, body: { message: "too many requests" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("a 5xx: upstream_unavailable", async () => {
        fake.script({ path: "/v2/pipeline", status: 503 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path: "/v2/pipeline", drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("no answer in time: timeout", async () => {
        const real = globalThis.fetch;
        globalThis.fetch = (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as any;
        try {
          expect((await failure(contract, call(ctx()))).code).toBe("timeout");
        } finally {
          globalThis.fetch = real;
        }
      });
    });
  }
});
