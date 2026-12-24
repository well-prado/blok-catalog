// The zoho-crm nodes against the fake Zoho CRM: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertRecords from "../nodes/v1/zoho-crm/upsert-records/upsert-records";
import upsertRecordsContract from "../nodes/v1/zoho-crm/upsert-records/upsert-records.contract.json";
import query from "../nodes/v1/zoho-crm/query/query";
import queryContract from "../nodes/v1/zoho-crm/query/query.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-zoho-crm-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { zoho: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("zoho-crm/upsert-records@1", () => {
  const input = { module: "Leads", records: [ { Last_Name: "Lovelace", Email: "ada@example.com" }, { Email: "x" } ], duplicateCheckFields: [ "Email" ] };

  test("POST /crm/v8/Leads/upsert: what it sends and what it answers", async () => {
    const out = await upsertRecords(input as any, ctx());
    expect(out).toEqual({ results: [ { ok: true, id: "35500", action: "insert", code: "SUCCESS", message: "record added" }, { ok: false, id: null, action: null, code: "MANDATORY_NOT_FOUND", message: "required field not found" } ] } as any);
    fits(out, upsertRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crm/v8/Leads/upsert");
    expect(req.body).toEqual({ data: [ { Last_Name: "Lovelace", Email: "ada@example.com" }, { Email: "x" } ], duplicate_check_fields: [ "Email" ] });
  });

  test("an expired token, under whatever status: unauthorized", async () => {
    fake.script({ path: "/crm/v8/Leads/upsert", status: 400, body: { code: "INVALID_TOKEN", message: "invalid oauth token" } });
    expect((await failure(upsertRecords(input as any, ctx()), upsertRecordsContract, conn)).code).toBe("unauthorized");
  });
});

describe("zoho-crm/query@1", () => {
  const input = { query: "select Last_Name from Leads where Email = 'ada@example.com'" };

  test("POST /crm/v8/coql: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ records: [ { Last_Name: "Lovelace", id: "35500" } ], more: false } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crm/v8/coql");
    expect(req.body).toEqual({ select_query: "select Last_Name from Leads where Email = 'ada@example.com'" });
  });

  test("nothing matches (204): an empty list", async () => {
    fake.script({ path: "/crm/v8/coql", status: 204 });
    expect(await query(input, ctx())).toEqual({ records: [], more: false });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertRecords, { module: "Leads", records: [ { Last_Name: "Lovelace", Email: "ada@example.com" }, { Email: "x" } ], duplicateCheckFields: [ "Email" ] }, upsertRecordsContract, "/crm/v8/Leads/upsert"],
  [query, { query: "select Last_Name from Leads where Email = 'ada@example.com'" }, queryContract, "/crm/v8/coql"],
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
    const e: any = await run(input, ctx({ connections: { zoho: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
