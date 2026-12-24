// The chargebee nodes against the fake Chargebee: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createCustomer from "../nodes/v1/chargebee/create-customer/create-customer";
import createCustomerContract from "../nodes/v1/chargebee/create-customer/create-customer.contract.json";
import createSubscription from "../nodes/v1/chargebee/create-subscription/create-subscription";
import createSubscriptionContract from "../nodes/v1/chargebee/create-subscription/create-subscription.contract.json";
import createCheckout from "../nodes/v1/chargebee/create-checkout/create-checkout";
import createCheckoutContract from "../nodes/v1/chargebee/create-checkout/create-checkout.contract.json";
import cancelSubscription from "../nodes/v1/chargebee/cancel-subscription/cancel-subscription";
import cancelSubscriptionContract from "../nodes/v1/chargebee/cancel-subscription/cancel-subscription.contract.json";
import listSubscriptions from "../nodes/v1/chargebee/list-subscriptions/list-subscriptions";
import listSubscriptionsContract from "../nodes/v1/chargebee/list-subscriptions/list-subscriptions.contract.json";
import listInvoices from "../nodes/v1/chargebee/list-invoices/list-invoices";
import listInvoicesContract from "../nodes/v1/chargebee/list-invoices/list-invoices.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { site: "fake-chargebee-site", apiKey: "fake-chargebee-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { chargebee: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("chargebee/create-customer@1", () => {
  const input = { id: "c1", email: "ada@example.com", firstName: "Ada" };

  test("POST /customers: what it sends and what it answers", async () => {
    const out = await createCustomer(input as any, ctx());
    expect(out).toEqual({ id: "c1" } as any);
    fits(out, createCustomerContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/customers");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ id: "c1", email: "ada@example.com", first_name: "Ada" });
  });

  test("the idempotency key is the step's, the same on a retry", async () => {
    await createCustomer(input, ctx());
    await createCustomer(input, ctx({ stepStarts: 2 }));
    const keys = fake.requests.map((r) => r.headers.get("chargebee-idempotency-key"));
    expect(keys[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(keys[1]).toBe(keys[0]);
  });
});

describe("chargebee/create-subscription@1", () => {
  const input = { customerId: "c1", items: [ { priceId: "pro-monthly", quantity: 1 } ], coupons: [ "WELCOME" ] };

  test("POST /customers/c1/subscription_for_items: what it sends and what it answers", async () => {
    const out = await createSubscription(input as any, ctx());
    expect(out).toEqual({ subscription: { id: "sub_1", customerId: "c1", status: "active", currency: "USD", items: [ { priceId: "pro-monthly", quantity: 1 } ], nextBillingAt: 1769904000, currentTermEnd: 1769904000, cancelledAt: null }, invoiceId: "INV-1" } as any);
    fits(out, createSubscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/customers/c1/subscription_for_items");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ "subscription_items[item_price_id][0]": "pro-monthly", "subscription_items[quantity][0]": "1", "coupon_ids[0]": "WELCOME" });
  });
});

describe("chargebee/create-checkout@1", () => {
  const input = { items: [ { priceId: "pro-monthly" } ], email: "ada@example.com" };

  test("POST /hosted_pages/checkout_new_for_items: what it sends and what it answers", async () => {
    const out = await createCheckout(input as any, ctx());
    expect(out).toEqual({ id: "h1", url: "https://acme.chargebee.com/pages/v3/h1/", expiresAt: 1767236400 } as any);
    fits(out, createCheckoutContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/hosted_pages/checkout_new_for_items");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ "subscription_items[item_price_id][0]": "pro-monthly", "customer[email]": "ada@example.com" });
  });
});

describe("chargebee/cancel-subscription@1", () => {
  const input = { id: "sub_1" };

  test("POST /subscriptions/sub_1/cancel_for_items: what it sends and what it answers", async () => {
    const out = await cancelSubscription(input as any, ctx());
    expect(out).toEqual({ subscription: { id: "sub_1", customerId: "c1", status: "non_renewing", currency: "USD", items: [ { priceId: "pro-monthly", quantity: 1 } ], nextBillingAt: 1769904000, currentTermEnd: 1769904000, cancelledAt: null } } as any);
    fits(out, cancelSubscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/subscriptions/sub_1/cancel_for_items");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ cancel_option: "end_of_term" });
  });
});

describe("chargebee/list-subscriptions@1", () => {
  const input = { customerId: "c1" };

  test("GET /subscriptions: what it sends and what it answers", async () => {
    const out = await listSubscriptions(input as any, ctx());
    expect(out).toEqual({ subscriptions: [ { id: "sub_1", customerId: "c1", status: "active", currency: "USD", items: [ { priceId: "pro-monthly", quantity: 1 } ], nextBillingAt: 1769904000, currentTermEnd: 1769904000, cancelledAt: null } ], cursor: null } as any);
    fits(out, listSubscriptionsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/subscriptions");
    expect(Object.fromEntries(req.query)).toEqual({ "customer_id[is]": "c1", limit: "20" });
  });
});

describe("chargebee/list-invoices@1", () => {
  const input = { status: "not_paid" };

  test("GET /invoices: what it sends and what it answers", async () => {
    const out = await listInvoices(input as any, ctx());
    expect(out).toEqual({ invoices: [ { id: "INV-1", customerId: "c1", subscriptionId: "sub_1", status: "not_paid", currency: "USD", totalCents: 2900, dueCents: 2900, date: 1767225600 } ], cursor: "n2" } as any);
    fits(out, listInvoicesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/invoices");
    expect(Object.fromEntries(req.query)).toEqual({ "status[is]": "not_paid", "sort_by[desc]": "date", limit: "20" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createCustomer, { id: "c1", email: "ada@example.com", firstName: "Ada" }, createCustomerContract, "/customers"],
  [createSubscription, { customerId: "c1", items: [ { priceId: "pro-monthly", quantity: 1 } ], coupons: [ "WELCOME" ] }, createSubscriptionContract, "/customers/c1/subscription_for_items"],
  [createCheckout, { items: [ { priceId: "pro-monthly" } ], email: "ada@example.com" }, createCheckoutContract, "/hosted_pages/checkout_new_for_items"],
  [cancelSubscription, { id: "sub_1" }, cancelSubscriptionContract, "/subscriptions/sub_1/cancel_for_items"],
  [listSubscriptions, { customerId: "c1" }, listSubscriptionsContract, "/subscriptions"],
  [listInvoices, { status: "not_paid" }, listInvoicesContract, "/invoices"],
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
    const e: any = await run(input, ctx({ connections: { chargebee: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
