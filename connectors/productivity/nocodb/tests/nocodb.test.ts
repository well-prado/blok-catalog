// The nocodb nodes against the fake NocoDB: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listRecords from "../nodes/v1/nocodb/list-records/list-records";
import listRecordsContract from "../nodes/v1/nocodb/list-records/list-records.contract.json";
import createRecords from "../nodes/v1/nocodb/create-records/create-records";
import createRecordsContract from "../nodes/v1/nocodb/create-records/create-records.contract.json";
import updateRecords from "../nodes/v1/nocodb/update-records/update-records";
import updateRecordsContract from "../nodes/v1/nocodb/update-records/update-records.contract.json";
import upsertRecords from "../nodes/v1/nocodb/upsert-records/upsert-records";
import upsertRecordsContract from "../nodes/v1/nocodb/upsert-records/upsert-records.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-nocodb-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { nocodb: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("nocodb/list-records@1", () => {
  const input = { baseId: "b1", tableId: "t1", where: "(Name,eq,Ada)" };

  test("GET /api/v3/data/b1/t1/records: what it sends and what it answers", async () => {
    const out = await listRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: "1", fields: { Name: "Ada" } } ], more: false } as any);
    fits(out, listRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v3/data/b1/t1/records");
    expect(Object.fromEntries(req.query)).toEqual({ where: "(Name,eq,Ada)", page: "1", pageSize: "25" });
  });
});

describe("nocodb/create-records@1", () => {
  const input = { baseId: "b1", tableId: "t1", records: [ { Name: "Ada" } ] };

  test("POST /api/v3/data/b1/t1/records: what it sends and what it answers", async () => {
    const out = await createRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: "1", fields: { Name: "Ada" } } ] } as any);
    fits(out, createRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v3/data/b1/t1/records");
    expect(req.body).toEqual([ { fields: { Name: "Ada" } } ]);
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });
});

describe("nocodb/update-records@1", () => {
  const input = { baseId: "b1", tableId: "t1", records: [ { id: "1", fields: { Name: "Ada" } } ] };

  test("PATCH /api/v3/data/b1/t1/records: what it sends and what it answers", async () => {
    const out = await updateRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: "1", fields: { Name: "Ada" } } ] } as any);
    fits(out, updateRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/v3/data/b1/t1/records");
    expect(req.body).toEqual([ { id: "1", fields: { Name: "Ada" } } ]);
  });
});

describe("nocodb/upsert-records@1", () => {
  const input = { baseId: "b1", tableId: "t1", records: [ { Name: "Ada" } ], mergeOn: [ "Name" ] };

  test("POST /api/v3/data/b1/t1/records/upsert: what it sends and what it answers", async () => {
    const out = await upsertRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: "1", fields: { Name: "Ada" } } ] } as any);
    fits(out, upsertRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v3/data/b1/t1/records/upsert");
    expect(req.body).toEqual({ fieldsToMergeOn: [ "Name" ], records: [ { fields: { Name: "Ada" } } ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listRecords, { baseId: "b1", tableId: "t1", where: "(Name,eq,Ada)" }, listRecordsContract, "/api/v3/data/b1/t1/records"],
  [createRecords, { baseId: "b1", tableId: "t1", records: [ { Name: "Ada" } ] }, createRecordsContract, "/api/v3/data/b1/t1/records"],
  [updateRecords, { baseId: "b1", tableId: "t1", records: [ { id: "1", fields: { Name: "Ada" } } ] }, updateRecordsContract, "/api/v3/data/b1/t1/records"],
  [upsertRecords, { baseId: "b1", tableId: "t1", records: [ { Name: "Ada" } ], mergeOn: [ "Name" ] }, upsertRecordsContract, "/api/v3/data/b1/t1/records/upsert"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { nocodb: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
