// The servicenow nodes against the fake ServiceNow: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createRecord from "../nodes/v1/servicenow/create-record/create-record";
import createRecordContract from "../nodes/v1/servicenow/create-record/create-record.contract.json";
import updateRecord from "../nodes/v1/servicenow/update-record/update-record";
import updateRecordContract from "../nodes/v1/servicenow/update-record/update-record.contract.json";
import queryRecords from "../nodes/v1/servicenow/query-records/query-records";
import queryRecordsContract from "../nodes/v1/servicenow/query-records/query-records.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { user: "fake-servicenow-user", password: "fake-servicenow-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { servicenow: { ...conn, instanceUrl: fake.url } },
  ...over,
});

describe("servicenow/create-record@1", () => {
  const input = { fields: { short_description: "Printer down", urgency: "2" } };

  test("POST /api/now/table/incident: what it sends and what it answers", async () => {
    const out = await createRecord(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "9d38", number: "INC0010001" } as any);
    fits(out, createRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/now/table/incident");
    expect(req.body).toEqual({ short_description: "Printer down", urgency: "2" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createRecord(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createRecordContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("servicenow/update-record@1", () => {
  const input = { id: "9d38", fields: { state: "6" } };

  test("PATCH /api/now/table/incident/9d38: what it sends and what it answers", async () => {
    const out = await updateRecord(input as any, ctx());
    expect(out).toEqual({ id: "9d38" } as any);
    fits(out, updateRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/now/table/incident/9d38");
    expect(req.body).toEqual({ state: "6" });
  });
});

describe("servicenow/query-records@1", () => {
  const input = { query: "active=true", fields: [ "number" ], limit: 1 };

  test("GET /api/now/table/incident: what it sends and what it answers", async () => {
    const out = await queryRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { number: "INC0010001" } ], total: 8 } as any);
    fits(out, queryRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/now/table/incident");
    expect(Object.fromEntries(req.query)).toEqual({ sysparm_query: "active=true", sysparm_fields: "number", sysparm_limit: "1", sysparm_exclude_reference_link: "true" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createRecord, { fields: { short_description: "Printer down", urgency: "2" } }, createRecordContract, "/api/now/table/incident"],
  [updateRecord, { id: "9d38", fields: { state: "6" } }, updateRecordContract, "/api/now/table/incident/9d38"],
  [queryRecords, { query: "active=true", fields: [ "number" ], limit: 1 }, queryRecordsContract, "/api/now/table/incident"],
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
    const e: any = await run(input, ctx({ connections: { servicenow: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
