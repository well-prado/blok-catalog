// The airtable nodes against the fake Airtable: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/base";
import getRecord from "../nodes/v1/airtable/get-record/get-record";
import getRecordContract from "../nodes/v1/airtable/get-record/get-record.contract.json";
import deleteRecords from "../nodes/v1/airtable/delete-records/delete-records";
import deleteRecordsContract from "../nodes/v1/airtable/delete-records/delete-records.contract.json";
import listBases from "../nodes/v1/airtable/list-bases/list-bases";
import listBasesContract from "../nodes/v1/airtable/list-bases/list-bases.contract.json";
import getSchema from "../nodes/v1/airtable/get-schema/get-schema";
import getSchemaContract from "../nodes/v1/airtable/get-schema/get-schema.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-airtable-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { airtable: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("airtable/get-record@1", () => {
  const input = { baseId: "app1", table: "Leads", recordId: "rec1" };

  test("GET /v0/app1/Leads/rec1: what it sends and what it answers", async () => {
    const out = await getRecord(input as any, ctx());
    expect(out).toEqual({ id: "rec1", createdTime: "2026-12-01T00:00:00Z", fields: { Name: "Ada" } } as any);
    fits(out, getRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v0/app1/Leads/rec1");
  });
});

describe("airtable/delete-records@1", () => {
  const input = { baseId: "app1", table: "Leads", recordIds: [ "rec1", "rec2" ] };

  test("DELETE /v0/app1/Leads: what it sends and what it answers", async () => {
    const out = await deleteRecords(input as any, ctx());
    expect(out).toEqual({ deletedIds: [ "rec1", "rec2" ] } as any);
    fits(out, deleteRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/v0/app1/Leads");
  });

  test("every id goes in records[]", async () => {
    await deleteRecords(input, ctx());
    expect(fake.requests[0]!.query.getAll("records[]")).toEqual(["rec1", "rec2"]);
  });
});

describe("airtable/list-bases@1", () => {
  const input = {};

  test("GET /v0/meta/bases: what it sends and what it answers", async () => {
    const out = await listBases(input as any, ctx());
    expect(out).toEqual({ bases: [ { id: "app1", name: "Sales", permission: "create" } ], offset: null } as any);
    fits(out, listBasesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v0/meta/bases");
  });
});

describe("airtable/get-schema@1", () => {
  const input = { baseId: "app1" };

  test("GET /v0/meta/bases/app1/tables: what it sends and what it answers", async () => {
    const out = await getSchema(input as any, ctx());
    expect(out).toEqual({ tables: [ { id: "tbl1", name: "Leads", fields: [ { id: "fld1", name: "Stage", type: "singleSelect", options: [ "New" ] } ], views: [ { id: "viw1", name: "All" } ] } ] } as any);
    fits(out, getSchemaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v0/meta/bases/app1/tables");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getRecord, { baseId: "app1", table: "Leads", recordId: "rec1" }, getRecordContract, "/v0/app1/Leads/rec1"],
  [deleteRecords, { baseId: "app1", table: "Leads", recordIds: [ "rec1", "rec2" ] }, deleteRecordsContract, "/v0/app1/Leads"],
  [listBases, {}, listBasesContract, "/v0/meta/bases"],
  [getSchema, { baseId: "app1" }, getSchemaContract, "/v0/meta/bases/app1/tables"],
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
    const e: any = await run(input, ctx({ connections: { airtable: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
