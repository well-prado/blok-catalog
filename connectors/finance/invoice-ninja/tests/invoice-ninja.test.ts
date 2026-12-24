// The invoice-ninja nodes against the fake Invoice Ninja: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createClient from "../nodes/v1/invoice-ninja/create-client/create-client";
import createClientContract from "../nodes/v1/invoice-ninja/create-client/create-client.contract.json";
import createInvoice from "../nodes/v1/invoice-ninja/create-invoice/create-invoice";
import createInvoiceContract from "../nodes/v1/invoice-ninja/create-invoice/create-invoice.contract.json";
import listInvoices from "../nodes/v1/invoice-ninja/list-invoices/list-invoices";
import listInvoicesContract from "../nodes/v1/invoice-ninja/list-invoices/list-invoices.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-invoice-ninja-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { invoiceninja: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("invoice-ninja/create-client@1", () => {
  const input = { name: "Acme", email: "ada@example.com" };

  test("POST /api/v1/clients: what it sends and what it answers", async () => {
    const out = await createClient(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "c1", number: "0001" } as any);
    fits(out, createClientContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/clients");
    expect(req.body).toEqual({ name: "Acme", contacts: [ { email: "ada@example.com", send_email: true } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createClient(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createClientContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("invoice-ninja/create-invoice@1", () => {
  const input = { clientId: "c1", items: [ { description: "Work", price: 100.5 } ], send: true };

  test("POST /api/v1/invoices: what it sends and what it answers", async () => {
    const out = await createInvoice(input as any, ctx());
    expect(out).toEqual({ status: "created", invoice: { id: "k1", number: "0001", clientId: "c1", status: "sent", amount: 100.5, balance: 100.5, date: "2026-01-01", dueDate: null, url: "https://invoicing.co/client/invoice/x" } } as any);
    fits(out, createInvoiceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/invoices");
    expect(Object.fromEntries(req.query)).toEqual({ send_email: "true" });
    expect(req.body).toEqual({ client_id: "c1", line_items: [ { product_key: "", notes: "Work", cost: 100.5, quantity: 1 } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createInvoice(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createInvoiceContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("invoice-ninja/list-invoices@1", () => {
  const input = { clientStatus: "unpaid" };

  test("GET /api/v1/invoices: what it sends and what it answers", async () => {
    const out = await listInvoices(input as any, ctx());
    expect(out).toEqual({ invoices: [ { id: "k1", number: "0001", clientId: "c1", status: "sent", amount: 100.5, balance: 100.5, date: "2026-01-01", dueDate: null, url: "https://invoicing.co/client/invoice/x" } ], total: 1 } as any);
    fits(out, listInvoicesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/invoices");
    expect(Object.fromEntries(req.query)).toEqual({ client_status: "unpaid", per_page: "20" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createClient, { name: "Acme", email: "ada@example.com" }, createClientContract, "/api/v1/clients"],
  [createInvoice, { clientId: "c1", items: [ { description: "Work", price: 100.5 } ], send: true }, createInvoiceContract, "/api/v1/invoices"],
  [listInvoices, { clientStatus: "unpaid" }, listInvoicesContract, "/api/v1/invoices"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test("HTTP 403 Invalid token, as the real server says it: unauthorized", async () => {
    fake.script({ path, status: 403, body: { message: "Invalid token", errors: [] } });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { invoiceninja: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
