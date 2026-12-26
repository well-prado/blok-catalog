// The xero nodes against the fake Xero: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertContact from "../nodes/v1/xero/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/xero/upsert-contact/upsert-contact.contract.json";
import createInvoice from "../nodes/v1/xero/create-invoice/create-invoice";
import createInvoiceContract from "../nodes/v1/xero/create-invoice/create-invoice.contract.json";
import listInvoices from "../nodes/v1/xero/list-invoices/list-invoices";
import listInvoicesContract from "../nodes/v1/xero/list-invoices/list-invoices.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-xero-accesstoken", tenantId: "fake-xero-tenantid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { xero: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("xero/upsert-contact@1", () => {
  const input = { name: "Ada", email: "ada@example.com" };

  test("POST /api.xro/2.0/Contacts: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ id: "c1", name: "Ada" } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api.xro/2.0/Contacts");
    expect(req.body).toEqual({ Contacts: [ { Name: "Ada", EmailAddress: "ada@example.com" } ] });
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });
});

describe("xero/create-invoice@1", () => {
  const input = { contactId: "c1", lines: [ { description: "Mug", quantity: 1, unitCents: 1990, accountCode: "200" } ], dueDate: "2027-01-10", authorise: true };

  test("POST /api.xro/2.0/Invoices: what it sends and what it answers", async () => {
    const out = await createInvoice(input as any, ctx());
    expect(out).toEqual({ id: "2437", number: "INV-1", invoiceStatus: "AUTHORISED", totalCents: 1990 } as any);
    fits(out, createInvoiceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api.xro/2.0/Invoices");
    expect(req.body).toEqual({ Invoices: [ { Type: "ACCREC", Contact: { ContactID: "c1" }, Status: "AUTHORISED", DueDate: "2027-01-10", LineItems: [ { Description: "Mug", Quantity: 1, UnitAmount: 19.9, AccountCode: "200" } ] } ] });
  });
});

describe("xero/list-invoices@1", () => {
  const input = { statuses: [ "AUTHORISED" ] };

  test("GET /api.xro/2.0/Invoices: what it sends and what it answers", async () => {
    const out = await listInvoices(input as any, ctx());
    expect(out).toEqual({ invoices: [ { id: "2437", number: "INV-1", invoiceStatus: "AUTHORISED", contactName: "Ada", currency: "BRL", totalCents: 1990, dueCents: 1990, dueDate: "2027-01-10" } ] } as any);
    fits(out, listInvoicesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api.xro/2.0/Invoices");
    expect(Object.fromEntries(req.query)).toEqual({ Statuses: "AUTHORISED", page: "1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertContact, { name: "Ada", email: "ada@example.com" }, upsertContactContract, "/api.xro/2.0/Contacts"],
  [createInvoice, { contactId: "c1", lines: [ { description: "Mug", quantity: 1, unitCents: 1990, accountCode: "200" } ], dueDate: "2027-01-10", authorise: true }, createInvoiceContract, "/api.xro/2.0/Invoices"],
  [listInvoices, { statuses: [ "AUTHORISED" ] }, listInvoicesContract, "/api.xro/2.0/Invoices"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test("a token without the scope, which comes as a 401: forbidden", async () => {
    fake.script({ path, status: 401, headers: { "www-authenticate": "insufficient_scope" }, body: { Detail: "AuthorizationUnsuccessful" }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("forbidden");
  });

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
    const e: any = await run(input, ctx({ connections: { xero: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
