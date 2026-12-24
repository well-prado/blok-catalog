// The quickbooks nodes against the fake QuickBooks Online: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createCustomer from "../nodes/v1/quickbooks/create-customer/create-customer";
import createCustomerContract from "../nodes/v1/quickbooks/create-customer/create-customer.contract.json";
import createInvoice from "../nodes/v1/quickbooks/create-invoice/create-invoice";
import createInvoiceContract from "../nodes/v1/quickbooks/create-invoice/create-invoice.contract.json";
import query from "../nodes/v1/quickbooks/query/query";
import queryContract from "../nodes/v1/quickbooks/query/query.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-quickbooks-accesstoken", realmId: "fake-quickbooks-realmid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { quickbooks: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("quickbooks/create-customer@1", () => {
  const input = { displayName: "Ada", email: "ada@example.com" };

  test("POST /v3/company/fake-quickbooks-realmid/customer: what it sends and what it answers", async () => {
    const out = await createCustomer(input as any, ctx());
    expect(out).toEqual({ id: "67", displayName: "Ada" } as any);
    fits(out, createCustomerContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v3/company/fake-quickbooks-realmid/customer");
    expect(Object.fromEntries(req.query)).toEqual({ requestid: "86dbfae4c92cd3869c30e7e9d1625918" });
    expect(req.body).toEqual({ DisplayName: "Ada", PrimaryEmailAddr: { Address: "ada@example.com" } });
  });

  test("a name already taken: conflict", async () => {
    fake.script({ path: "/v3/company/*/customer", status: 400, body: { Fault: { Error: [{ Message: "Duplicate Name Exists Error", code: "6240" }], type: "ValidationFault" } } });
    expect((await failure(createCustomer(input, ctx()), createCustomerContract, conn)).code).toBe("conflict");
  });
});

describe("quickbooks/create-invoice@1", () => {
  const input = { customerId: "67", lines: [ { itemId: "1", amountCents: 1990 } ] };

  test("POST /v3/company/fake-quickbooks-realmid/invoice: what it sends and what it answers", async () => {
    const out = await createInvoice(input as any, ctx());
    expect(out).toEqual({ id: "130", number: "1037", totalCents: 1990, balanceCents: 1990 } as any);
    fits(out, createInvoiceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v3/company/fake-quickbooks-realmid/invoice");
    expect(req.body).toEqual({ CustomerRef: { value: "67" }, Line: [ { DetailType: "SalesItemLineDetail", Amount: 19.9, SalesItemLineDetail: { ItemRef: { value: "1" } } } ] });
  });
});

describe("quickbooks/query@1", () => {
  const input = { query: "select * from Customer" };

  test("GET /v3/company/fake-quickbooks-realmid/query: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ entity: "Customer", rows: [ { Id: "67", DisplayName: "Ada" } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v3/company/fake-quickbooks-realmid/query");
    expect(Object.fromEntries(req.query)).toEqual({ query: "select * from Customer" });
  });

  test("nothing matches: no rows", async () => {
    fake.script({ path: "/v3/company/*/query", body: { QueryResponse: {} } });
    expect(await query(input, ctx())).toEqual({ entity: null, rows: [] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createCustomer, { displayName: "Ada", email: "ada@example.com" }, createCustomerContract, "/v3/company/fake-quickbooks-realmid/customer"],
  [createInvoice, { customerId: "67", lines: [ { itemId: "1", amountCents: 1990 } ] }, createInvoiceContract, "/v3/company/fake-quickbooks-realmid/invoice"],
  [query, { query: "select * from Customer" }, queryContract, "/v3/company/fake-quickbooks-realmid/query"],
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
    const e: any = await run(input, ctx({ connections: { quickbooks: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
