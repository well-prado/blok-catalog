// The seatable nodes against the fake SeaTable: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listRows from "../nodes/v1/seatable/list-rows/list-rows";
import listRowsContract from "../nodes/v1/seatable/list-rows/list-rows.contract.json";
import addRows from "../nodes/v1/seatable/add-rows/add-rows";
import addRowsContract from "../nodes/v1/seatable/add-rows/add-rows.contract.json";
import updateRows from "../nodes/v1/seatable/update-rows/update-rows";
import updateRowsContract from "../nodes/v1/seatable/update-rows/update-rows.contract.json";
import query from "../nodes/v1/seatable/query/query";
import queryContract from "../nodes/v1/seatable/query/query.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-seatable-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { seatable: { ...conn, url: fake.url } },
  ...over,
});

describe("seatable/list-rows@1", () => {
  const input = { table: "Contacts" };

  test("GET /api-gateway/api/v2/dtables/u1/rows/: what it sends and what it answers", async () => {
    const out = await listRows(input as any, ctx());
    expect(out).toEqual({ rows: [ { _id: "r1", _mtime: "2026-01-01T00:00:00Z", Name: "Ada" } ] } as any);
    fits(out, listRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api-gateway/api/v2/dtables/u1/rows/");
    expect(Object.fromEntries(req.query)).toEqual({ table_name: "Contacts", limit: "100", convert_keys: "true" });
    expect(req.headers.get("authorization")).toBe("Bearer base-token");
  });
});

describe("seatable/add-rows@1", () => {
  const input = { table: "Contacts", rows: [ { Name: "Ada" } ] };

  test("POST /api-gateway/api/v2/dtables/u1/rows/: what it sends and what it answers", async () => {
    const out = await addRows(input as any, ctx());
    expect(out).toEqual({ status: "created", ids: [ "r1" ] } as any);
    fits(out, addRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api-gateway/api/v2/dtables/u1/rows/");
    expect(req.body).toEqual({ table_name: "Contacts", rows: [ { Name: "Ada" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addRows(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addRowsContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("seatable/update-rows@1", () => {
  const input = { table: "Contacts", updates: [ { id: "r1", values: { Name: "Ada L." } } ] };

  test("PUT /api-gateway/api/v2/dtables/u1/rows/: what it sends and what it answers", async () => {
    const out = await updateRows(input as any, ctx());
    expect(out).toEqual({ updated: 1 } as any);
    fits(out, updateRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api-gateway/api/v2/dtables/u1/rows/");
    expect(req.body).toEqual({ table_name: "Contacts", updates: [ { row_id: "r1", row: { Name: "Ada L." } } ] });
  });
});

describe("seatable/query@1", () => {
  const input = { sql: "select Name from Contacts where Age > ?", params: [ 30 ] };

  test("POST /api-gateway/api/v2/dtables/u1/sql/: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ rows: [ { Name: "Ada" } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api-gateway/api/v2/dtables/u1/sql/");
    expect(req.body).toEqual({ sql: "select Name from Contacts where Age > ?", parameters: [ 30 ], convert_keys: true });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listRows, { table: "Contacts" }, listRowsContract, "/api-gateway/api/v2/dtables/u1/rows/"],
  [addRows, { table: "Contacts", rows: [ { Name: "Ada" } ] }, addRowsContract, "/api-gateway/api/v2/dtables/u1/rows/"],
  [updateRows, { table: "Contacts", updates: [ { id: "r1", values: { Name: "Ada L." } } ] }, updateRowsContract, "/api-gateway/api/v2/dtables/u1/rows/"],
  [query, { sql: "select Name from Contacts where Age > ?", params: [ 30 ] }, queryContract, "/api-gateway/api/v2/dtables/u1/sql/"],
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
    const e: any = await run(input, ctx({ connections: { seatable: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
