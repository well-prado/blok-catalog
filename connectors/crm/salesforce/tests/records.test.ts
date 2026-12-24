// The salesforce nodes against the fake Salesforce: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/records";
import getRecord from "../nodes/v1/salesforce/get-record/get-record";
import getRecordContract from "../nodes/v1/salesforce/get-record/get-record.contract.json";
import createRecord from "../nodes/v1/salesforce/create-record/create-record";
import createRecordContract from "../nodes/v1/salesforce/create-record/create-record.contract.json";
import updateRecord from "../nodes/v1/salesforce/update-record/update-record";
import updateRecordContract from "../nodes/v1/salesforce/update-record/update-record.contract.json";
import deleteRecord from "../nodes/v1/salesforce/delete-record/delete-record";
import deleteRecordContract from "../nodes/v1/salesforce/delete-record/delete-record.contract.json";
import search from "../nodes/v1/salesforce/search/search";
import searchContract from "../nodes/v1/salesforce/search/search.contract.json";
import describeObject from "../nodes/v1/salesforce/describe-object/describe-object";
import describeObjectContract from "../nodes/v1/salesforce/describe-object/describe-object.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { instanceUrl: "fake-salesforce-instanceurl", accessToken: "fake-salesforce-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { salesforce: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("salesforce/get-record@1", () => {
  const input = { sobject: "Contact", recordId: "003000000000001AAA", fields: [ "Id", "Email" ] };

  test("GET /services/data/v62.0/sobjects/Contact/003000000000001AAA: what it sends and what it answers", async () => {
    const out = await getRecord(input as any, ctx());
    expect(out).toEqual({ id: "003000000000001AAA", record: { Id: "003000000000001AAA", Email: "ana@example.com" } } as any);
    fits(out, getRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/services/data/v62.0/sobjects/Contact/003000000000001AAA");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "Id,Email" });
  });
});

describe("salesforce/create-record@1", () => {
  const input = { sobject: "Lead", fields: { LastName: "Dias", Company: "Blok" } };

  test("POST /services/data/v62.0/sobjects/Lead: what it sends and what it answers", async () => {
    const out = await createRecord(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "00Q000000000001AAA" } as any);
    fits(out, createRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/services/data/v62.0/sobjects/Lead");
    expect(req.body).toEqual({ LastName: "Dias", Company: "Blok" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createRecord(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createRecordContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("salesforce/update-record@1", () => {
  const input = { sobject: "Contact", recordId: "003000000000001AAA", fields: { Title: "CTO" } };

  test("PATCH /services/data/v62.0/sobjects/Contact/003000000000001AAA: what it sends and what it answers", async () => {
    const out = await updateRecord(input as any, ctx());
    expect(out).toEqual({ id: "003000000000001AAA" } as any);
    fits(out, updateRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/services/data/v62.0/sobjects/Contact/003000000000001AAA");
    expect(req.body).toEqual({ Title: "CTO" });
  });
});

describe("salesforce/delete-record@1", () => {
  const input = { sobject: "Contact", recordId: "003000000000001AAA" };

  test("DELETE /services/data/v62.0/sobjects/Contact/003000000000001AAA: what it sends and what it answers", async () => {
    const out = await deleteRecord(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/services/data/v62.0/sobjects/Contact/003000000000001AAA");
  });

  test("already gone: no error", async () => {
    expect(await deleteRecord({ sobject: "Contact", recordId: "003000000000009AAA" }, ctx())).toEqual({ deleted: false });
  });
});

describe("salesforce/search@1", () => {
  const input = { text: "ana", sobjects: [ { name: "Contact", fields: [ "Id", "Name" ] } ] };

  test("POST /services/data/v62.0/parameterizedSearch: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ records: [ { sobject: "Contact", id: "003000000000001AAA", record: { Id: "003000000000001AAA", Name: "Ana" } } ] } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/services/data/v62.0/parameterizedSearch");
    expect(req.body).toEqual({ q: "ana", in: "ALL", sobjects: [ { name: "Contact", fields: [ "Id", "Name" ], limit: 20 } ] });
  });
});

describe("salesforce/describe-object@1", () => {
  const input = { sobject: "Lead" };

  test("GET /services/data/v62.0/sobjects/Lead/describe: what it sends and what it answers", async () => {
    const out = await describeObject(input as any, ctx());
    expect(out).toEqual({ label: "Lead", fields: [ { name: "Status", label: "Status", type: "picklist", required: false, custom: false, externalId: false, options: [ "Open" ], referenceTo: [] } ] } as any);
    fits(out, describeObjectContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/services/data/v62.0/sobjects/Lead/describe");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getRecord, { sobject: "Contact", recordId: "003000000000001AAA", fields: [ "Id", "Email" ] }, getRecordContract, "/services/data/v62.0/sobjects/Contact/003000000000001AAA"],
  [createRecord, { sobject: "Lead", fields: { LastName: "Dias", Company: "Blok" } }, createRecordContract, "/services/data/v62.0/sobjects/Lead"],
  [updateRecord, { sobject: "Contact", recordId: "003000000000001AAA", fields: { Title: "CTO" } }, updateRecordContract, "/services/data/v62.0/sobjects/Contact/003000000000001AAA"],
  [deleteRecord, { sobject: "Contact", recordId: "003000000000001AAA" }, deleteRecordContract, "/services/data/v62.0/sobjects/Contact/003000000000001AAA"],
  [search, { text: "ana", sobjects: [ { name: "Contact", fields: [ "Id", "Name" ] } ] }, searchContract, "/services/data/v62.0/parameterizedSearch"],
  [describeObject, { sobject: "Lead" }, describeObjectContract, "/services/data/v62.0/sobjects/Lead/describe"],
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
    if (status === 404 && ["salesforce/delete-record@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { salesforce: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
