// The snowflake nodes against the fake SQL API (fake/server.ts): one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash, createPublicKey, createVerify, generateKeyPairSync } from "node:crypto";
import { startFakeSnowflake, TOKEN } from "../fake/server";
import executeContract from "../nodes/v1/snowflake/execute/execute.contract.json";
import queryContract from "../nodes/v1/snowflake/query/query.contract.json";
import execute from "../nodes/v1/snowflake/execute/execute";
import query from "../nodes/v1/snowflake/query/query";

const fake = startFakeSnowflake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: object = {}, conn: object = {}) => ({
  stepKey: "run_1:save", attempt: 1, stepStarts: 1,
  connections: { snowflake: { account: "acme-main", token: TOKEN, apiBase: fake.url, warehouse: "WH", ...conn } }, ...over,
});
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(TOKEN);
  return e as Error & { code: string };
}

describe("snowflake/query@1", () => {
  test("typed rows from every partition, and typed bindings", async () => {
    const out = await query({ sql: "select * from t where id = ? and x = ? and y = ? and z = ?", params: [1, 0.5, true, { a: 1 }] }, ctx());
    expect(out.rows).toHaveLength(3);
    expect(out.rows[0]).toEqual({
      ID: 1, PRICE: "12.50", RATE: 0.5, OK: true, DAY: "2020-01-01", AT: "2026-01-02T03:04:05.123Z", ATZ: "2021-03-19T17:06:59.000Z",
      CLOCK: "23:01:59.000", DOC: { a: [1] }, NAME: "Ada",
    });
    expect(out.rows[2]).toMatchObject({ ID: "9007199254740993", NAME: null });
    expect(out).toMatchObject({ truncated: false, queryId: "q-1" });
    expect(fake.requests[0]!.body).toMatchObject({
      warehouse: "WH", timeout: 60,
      bindings: { 1: { type: "FIXED", value: "1" }, 2: { type: "REAL", value: "0.5" }, 3: { type: "BOOLEAN", value: "true" }, 4: { type: "TEXT", value: '{"a":1}' } },
    });
  });

  test("maxRows leaves the other partitions alone", async () => {
    expect(await query({ sql: "select 1", maxRows: 1 }, ctx())).toMatchObject({ truncated: true });
    expect(fake.requests).toHaveLength(1);
  });

  test("a running statement is waited for, up to timeoutMs", async () => {
    expect((await query({ sql: "select slow" }, ctx())).queryId).toBe("slow-1");
    expect((await failure(query({ sql: "select never", timeoutMs: 900 }, ctx()), queryContract)).code).toBe("timeout");
  });

  test("only reads", async () => {
    for (const sql of ["delete from t", "-- c\n drop table t", "// c\n insert into t values (1)", "show tables ->> drop table t", "create table t (a int)"])
      expect((await failure(query({ sql }, ctx()), queryContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("refusals become common codes", async () => {
    const code = async (sql: string, conn = {}) => (await failure(query({ sql }, ctx({}, conn)), queryContract)).code;
    expect(await code("select * from nope")).toBe("not_found");
    expect(await code("select * from secret")).toBe("forbidden");
    expect(await code("select selec 1")).toBe("invalid_input");
    expect(await code("select 1", { token: "wrong-token" })).toBe("unauthorized");
    for (const [status, want] of [[403, "forbidden"], [408, "timeout"], [429, "rate_limited"], [503, "upstream_unavailable"]] as const) {
      fake.script({ path: "/api/v2/statements", status, body: { message: "x" } });
      expect(await code("select 1")).toBe(want);
    }
    fake.script({ path: "/api/v2/statements", drop: true });
    expect(await code("select 1")).toBe("upstream_unavailable");
  });

  test("a 429 tells BLOK how long Snowflake asked to wait", async () => {
    using busy = Bun.serve({ port: 0, fetch: () => Response.json({ message: "x" }, { status: 429, headers: { "retry-after": "7" } }) });
    const refused = await failure(query({ sql: "select 1" }, ctx({}, { apiBase: busy.url.origin })), queryContract);
    expect([refused.code, (refused as any).retryAfterMs]).toEqual(["rate_limited", 7000]);
  });

  test("a key pair signs a JWT the way Snowflake documents it", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const shell = privateKey.replaceAll("\n", "\\n"); // as a shell binds it
    await query({ sql: "select 1", maxRows: 1 }, ctx({}, { token: undefined, account: "xy12345.us-east-1", user: "ada", privateKey: shell }));
    const { headers } = fake.requests[0]!;
    expect(headers.get("x-snowflake-authorization-token-type")).toBe("KEYPAIR_JWT");
    const [head, claims, signature] = headers.get("authorization")!.slice(7).split(".") as [string, string, string];
    expect(createVerify("RSA-SHA256").update(`${head}.${claims}`).verify(publicKey, signature, "base64url")).toBe(true);
    const print = createHash("sha256").update(createPublicKey(publicKey).export({ type: "spki", format: "der" })).digest("base64");
    const said = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(said).toMatchObject({ iss: `XY12345.ADA.SHA256:${print}`, sub: "XY12345.ADA" });
    expect(said.exp - said.iat).toBeLessThanOrEqual(3600);
    const e: any = await query({ sql: "select 1" }, ctx({}, { token: undefined, user: "ada", privateKey: "no key" })).catch((e) => e);
    expect(e.code).toBeUndefined();
  });
});

describe("snowflake/execute@1", () => {
  test("answers what changed", async () => {
    expect(await execute({ sql: "merge into t" }, ctx())).toEqual({ affectedRows: 3, inserted: 1, updated: 2, deleted: 0, queryId: expect.stringMatching(/^w-/) as any });
    expect(fake.requests[0]!.query.get("retry")).toBeNull();
  });

  test("a repeated step sends the same request id with retry=true, and nothing runs twice", async () => {
    const before = fake.runs();
    const key = { stepKey: "run_9:save" };
    const first = await execute({ sql: "insert into t" }, ctx(key));
    expect(await execute({ sql: "insert into t" }, ctx({ ...key, stepStarts: 2 }))).toEqual(first);
    expect(fake.runs()).toBe(before + 1);
    const [a, b] = fake.requests.map((r) => r.query);
    expect(a!.get("requestId")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(b!.get("requestId")).toBe(a!.get("requestId"));
    expect(b!.get("retry")).toBe("true");
  });

  test("a lost answer and a timeout are safe to retry, and the contract says so", async () => {
    fake.script({ path: "/api/v2/statements", drop: true });
    expect((await failure(execute({ sql: "insert into t" }, ctx()), executeContract)).code).toBe("upstream_unavailable");
    expect(executeContract.retryable).toEqual(["rate_limited", "timeout", "upstream_unavailable"]);
  });
});
