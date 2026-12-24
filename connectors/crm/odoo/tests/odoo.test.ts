// The odoo nodes against the fake Odoo: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createRecords from "../nodes/v1/odoo/create-records/create-records";
import createRecordsContract from "../nodes/v1/odoo/create-records/create-records.contract.json";
import updateRecords from "../nodes/v1/odoo/update-records/update-records";
import updateRecordsContract from "../nodes/v1/odoo/update-records/update-records.contract.json";
import searchRecords from "../nodes/v1/odoo/search-records/search-records";
import searchRecordsContract from "../nodes/v1/odoo/search-records/search-records.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-odoo-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { odoo: { ...conn, url: fake.url } },
  ...over,
});

describe("odoo/create-records@1", () => {
  const input = { model: "crm.lead", records: [ { name: "Site", email_from: "ada@example.com" } ] };

  test("POST /json/2/crm.lead/create: what it sends and what it answers", async () => {
    const out = await createRecords(input as any, ctx());
    expect(out).toEqual({ status: "created", ids: [ 25 ] } as any);
    fits(out, createRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/json/2/crm.lead/create");
    expect(req.body).toEqual({ vals_list: [ { name: "Site", email_from: "ada@example.com" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createRecords(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createRecordsContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("odoo/update-records@1", () => {
  const input = { model: "crm.lead", ids: [ 25 ], values: { priority: "2" } };

  test("POST /json/2/crm.lead/write: what it sends and what it answers", async () => {
    const out = await updateRecords(input as any, ctx());
    expect(out).toEqual({ ids: [ 25 ] } as any);
    fits(out, updateRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/json/2/crm.lead/write");
    expect(req.body).toEqual({ ids: [ 25 ], vals: { priority: "2" } });
  });
});

describe("odoo/search-records@1", () => {
  const input = { model: "res.partner", domain: [ [ "is_company", "=", true ] ], fields: [ "name" ] };

  test("POST /json/2/res.partner/search_read: what it sends and what it answers", async () => {
    const out = await searchRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: 25, name: "Deco Addict" } ] } as any);
    fits(out, searchRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/json/2/res.partner/search_read");
    expect(req.body).toEqual({ domain: [ [ "is_company", "=", true ] ], fields: [ "name" ], limit: 100 });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createRecords, { model: "crm.lead", records: [ { name: "Site", email_from: "ada@example.com" } ] }, createRecordsContract, "/json/2/crm.lead/create"],
  [updateRecords, { model: "crm.lead", ids: [ 25 ], values: { priority: "2" } }, updateRecordsContract, "/json/2/crm.lead/write"],
  [searchRecords, { model: "res.partner", domain: [ [ "is_company", "=", true ] ], fields: [ "name" ] }, searchRecordsContract, "/json/2/res.partner/search_read"],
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

  test("a Python error behind a 500: invalid_input, not a retry", async () => {
    fake.script({ path, status: 500, body: { name: "builtins.ValueError", message: "Invalid field 'nope' in 'crm.lead'" } });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toBe("Invalid field 'nope' in 'crm.lead'");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { odoo: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
