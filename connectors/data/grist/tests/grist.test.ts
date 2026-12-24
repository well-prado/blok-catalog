// The grist nodes against the fake Grist: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listRecords from "../nodes/v1/grist/list-records/list-records";
import listRecordsContract from "../nodes/v1/grist/list-records/list-records.contract.json";
import upsertRecords from "../nodes/v1/grist/upsert-records/upsert-records";
import upsertRecordsContract from "../nodes/v1/grist/upsert-records/upsert-records.contract.json";
import addRecords from "../nodes/v1/grist/add-records/add-records";
import addRecordsContract from "../nodes/v1/grist/add-records/add-records.contract.json";
import query from "../nodes/v1/grist/query/query";
import queryContract from "../nodes/v1/grist/query/query.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-grist-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { grist: { ...conn, url: fake.url } },
  ...over,
});

describe("grist/list-records@1", () => {
  const input = { docId: "d1", table: "Pets", filter: { pet: [ "cat" ] }, sort: "-age" };

  test("GET /api/docs/d1/tables/Pets/records: what it sends and what it answers", async () => {
    const out = await listRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: 1, fields: { pet: "cat", age: 3 } } ] } as any);
    fits(out, listRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/docs/d1/tables/Pets/records");
    expect(Object.fromEntries(req.query)).toEqual({ filter: "{\"pet\":[\"cat\"]}", sort: "-age", limit: "100" });
  });
});

describe("grist/upsert-records@1", () => {
  const input = { docId: "d1", table: "Pets", records: [ { key: { name: "Tom" }, fields: { age: 4 } } ] };

  test("PUT /api/docs/d1/tables/Pets/records: what it sends and what it answers", async () => {
    const out = await upsertRecords(input as any, ctx());
    expect(out).toEqual({ saved: 1 } as any);
    fits(out, upsertRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/docs/d1/tables/Pets/records");
    expect(req.body).toEqual({ records: [ { require: { name: "Tom" }, fields: { age: 4 } } ] });
  });
});

describe("grist/add-records@1", () => {
  const input = { docId: "d1", table: "Pets", records: [ { name: "Tom", age: 3 } ] };

  test("POST /api/docs/d1/tables/Pets/records: what it sends and what it answers", async () => {
    const out = await addRecords(input as any, ctx());
    expect(out).toEqual({ status: "created", ids: [ 5 ] } as any);
    fits(out, addRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/docs/d1/tables/Pets/records");
    expect(req.body).toEqual({ records: [ { fields: { name: "Tom", age: 3 } } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addRecords(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addRecordsContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("grist/query@1", () => {
  const input = { docId: "d1", sql: "select name from Pets where age > ?", args: [ 2 ] };

  test("POST /api/docs/d1/sql: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ rows: [ { name: "Tom" } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/docs/d1/sql");
    expect(req.body).toEqual({ sql: "select name from Pets where age > ?", args: [ 2 ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listRecords, { docId: "d1", table: "Pets", filter: { pet: [ "cat" ] }, sort: "-age" }, listRecordsContract, "/api/docs/d1/tables/Pets/records"],
  [upsertRecords, { docId: "d1", table: "Pets", records: [ { key: { name: "Tom" }, fields: { age: 4 } } ] }, upsertRecordsContract, "/api/docs/d1/tables/Pets/records"],
  [addRecords, { docId: "d1", table: "Pets", records: [ { name: "Tom", age: 3 } ] }, addRecordsContract, "/api/docs/d1/tables/Pets/records"],
  [query, { docId: "d1", sql: "select name from Pets where age > ?", args: [ 2 ] }, queryContract, "/api/docs/d1/sql"],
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
    const e: any = await run(input, ctx({ connections: { grist: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
