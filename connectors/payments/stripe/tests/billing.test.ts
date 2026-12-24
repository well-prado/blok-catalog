// The stripe nodes against the fake Stripe: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/billing";
import createCheckoutSession from "../nodes/v1/stripe/create-checkout-session/create-checkout-session";
import createCheckoutSessionContract from "../nodes/v1/stripe/create-checkout-session/create-checkout-session.contract.json";
import findCustomers from "../nodes/v1/stripe/find-customers/find-customers";
import findCustomersContract from "../nodes/v1/stripe/find-customers/find-customers.contract.json";
import createSubscription from "../nodes/v1/stripe/create-subscription/create-subscription";
import createSubscriptionContract from "../nodes/v1/stripe/create-subscription/create-subscription.contract.json";
import getSubscription from "../nodes/v1/stripe/get-subscription/get-subscription";
import getSubscriptionContract from "../nodes/v1/stripe/get-subscription/get-subscription.contract.json";
import cancelSubscription from "../nodes/v1/stripe/cancel-subscription/cancel-subscription";
import cancelSubscriptionContract from "../nodes/v1/stripe/cancel-subscription/cancel-subscription.contract.json";
import createInvoice from "../nodes/v1/stripe/create-invoice/create-invoice";
import createInvoiceContract from "../nodes/v1/stripe/create-invoice/create-invoice.contract.json";
import listInvoices from "../nodes/v1/stripe/list-invoices/list-invoices";
import listInvoicesContract from "../nodes/v1/stripe/list-invoices/list-invoices.contract.json";
import getPayment from "../nodes/v1/stripe/get-payment/get-payment";
import getPaymentContract from "../nodes/v1/stripe/get-payment/get-payment.contract.json";
import listPayments from "../nodes/v1/stripe/list-payments/list-payments";
import listPaymentsContract from "../nodes/v1/stripe/list-payments/list-payments.contract.json";
import createPortalSession from "../nodes/v1/stripe/create-portal-session/create-portal-session";
import createPortalSessionContract from "../nodes/v1/stripe/create-portal-session/create-portal-session.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { secretKey: "fake-stripe-secretkey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { stripe: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("stripe/create-checkout-session@1", () => {
  const input = { mode: "payment", items: [ { name: "Course", amount: 9900, currency: "BRL" } ], successUrl: "https://example.com/ok", clientReferenceId: "order-42" };

  test("POST /v1/checkout/sessions: what it sends and what it answers", async () => {
    const out = await createCheckoutSession(input as any, ctx());
    expect(out).toEqual({ sessionId: "cs_1", url: "https://checkout.stripe.com/c/1", expiresAt: 1800000000 } as any);
    fits(out, createCheckoutSessionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/checkout/sessions");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ mode: "payment", "line_items[0][price_data][currency]": "brl", "line_items[0][price_data][unit_amount]": "9900", "line_items[0][price_data][product_data][name]": "Course", "line_items[0][quantity]": "1", success_url: "https://example.com/ok", client_reference_id: "order-42" });
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });
});

describe("stripe/find-customers@1", () => {
  const input = { email: "ana@example.com" };

  test("GET /v1/customers: what it sends and what it answers", async () => {
    const out = await findCustomers(input as any, ctx());
    expect(out).toEqual({ customers: [ { customerId: "cus_1", email: "ana@example.com", name: null, phone: null, metadata: {}, created: 1700000000 } ], nextCursor: "cus_1" } as any);
    fits(out, findCustomersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/customers");
    expect(Object.fromEntries(req.query)).toEqual({ email: "ana@example.com", limit: "20" });
  });
});

describe("stripe/create-subscription@1", () => {
  const input = { customer: "cus_1", items: [ { price: "price_1", quantity: 2 } ], trialDays: 7 };

  test("POST /v1/subscriptions: what it sends and what it answers", async () => {
    const out = await createSubscription(input as any, ctx());
    expect(out).toEqual({ subscriptionId: "sub_1", status: "active", customer: "cus_1", items: [ { id: "si_1", price: "price_1", quantity: 2 } ], currentPeriodEnd: 1800000000, cancelAtPeriodEnd: false, trialEnd: null } as any);
    fits(out, createSubscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/subscriptions");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ customer: "cus_1", "items[0][price]": "price_1", "items[0][quantity]": "2", trial_period_days: "7" });
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });
});

describe("stripe/get-subscription@1", () => {
  const input = { subscriptionId: "sub_1" };

  test("GET /v1/subscriptions/sub_1: what it sends and what it answers", async () => {
    const out = await getSubscription(input as any, ctx());
    expect(out).toEqual({ subscriptionId: "sub_1", status: "active", customer: "cus_1", items: [ { id: "si_1", price: "price_1", quantity: 2 } ], currentPeriodEnd: 1800000000, cancelAtPeriodEnd: false, trialEnd: null } as any);
    fits(out, getSubscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/subscriptions/sub_1");
  });
});

describe("stripe/cancel-subscription@1", () => {
  const input = { subscriptionId: "sub_1", when: "now" };

  test("DELETE /v1/subscriptions/sub_1: what it sends and what it answers", async () => {
    const out = await cancelSubscription(input as any, ctx());
    expect(out).toEqual({ subscriptionId: "sub_1", status: "active", customer: "cus_1", items: [ { id: "si_1", price: "price_1", quantity: 2 } ], currentPeriodEnd: 1800000000, cancelAtPeriodEnd: false, trialEnd: null } as any);
    fits(out, cancelSubscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/v1/subscriptions/sub_1");
  });

  test("at the period's end", async () => {
    await cancelSubscription({ subscriptionId: "sub_1", when: "period_end" }, ctx());
    expect(fake.requests[0]).toMatchObject({ method: "POST", body: "cancel_at_period_end=true" });
  });
});

describe("stripe/create-invoice@1", () => {
  const input = { customer: "cus_1", items: [ { description: "Work", amount: 5000, currency: "brl" } ], daysUntilDue: 7 };

  test("POST /v1/invoices/in_1/send: what it sends and what it answers", async () => {
    const out = await createInvoice(input as any, ctx());
    expect(out).toEqual({ invoiceId: "in_1", number: "A-1", status: "open", amountDue: 5000, currency: "brl", url: "https://invoice.stripe.com/i/1", pdf: null } as any);
    fits(out, createInvoiceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/invoices/in_1/send");
  });

  test("each call has its own key, and the line goes in this invoice", async () => {
    await createInvoice(input, ctx());
    expect(fake.requests.map((r) => r.headers.get("idempotency-key"))).toEqual(["run_1:step:invoice", "run_1:step:item-0", "run_1:step:finalize", "run_1:step:send"]);
    expect(Object.fromEntries(new URLSearchParams(fake.requests[1]!.body))).toEqual({ customer: "cus_1", invoice: "in_1", description: "Work", amount: "5000", currency: "brl" });
  });
});

describe("stripe/list-invoices@1", () => {
  const input = { customer: "cus_1", status: "open" };

  test("GET /v1/invoices: what it sends and what it answers", async () => {
    const out = await listInvoices(input as any, ctx());
    expect(out).toEqual({ invoices: [ { invoiceId: "in_1", number: "A-1", status: "open", amountDue: 5000, currency: "brl", url: "https://invoice.stripe.com/i/1", pdf: null } ], nextCursor: "in_1" } as any);
    fits(out, listInvoicesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/invoices");
    expect(Object.fromEntries(req.query)).toEqual({ customer: "cus_1", status: "open", limit: "20" });
  });
});

describe("stripe/get-payment@1", () => {
  const input = { paymentIntentId: "pi_1" };

  test("GET /v1/payment_intents/pi_1: what it sends and what it answers", async () => {
    const out = await getPayment(input as any, ctx());
    expect(out).toEqual({ paymentIntentId: "pi_1", status: "succeeded", amount: 1000, amountReceived: 1000, currency: "brl", customer: "cus_1", description: null, metadata: { order: "42" }, created: 1700000000 } as any);
    fits(out, getPaymentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/payment_intents/pi_1");
  });
});

describe("stripe/list-payments@1", () => {
  const input = { createdFrom: 1700000000 };

  test("GET /v1/payment_intents: what it sends and what it answers", async () => {
    const out = await listPayments(input as any, ctx());
    expect(out).toEqual({ payments: [ { paymentIntentId: "pi_1", status: "succeeded", amount: 1000, amountReceived: 1000, currency: "brl", customer: "cus_1", description: null, metadata: { order: "42" }, created: 1700000000 } ], nextCursor: "pi_1" } as any);
    fits(out, listPaymentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/payment_intents");
    expect(Object.fromEntries(req.query)).toEqual({ "created[gte]": "1700000000", limit: "20" });
  });
});

describe("stripe/create-portal-session@1", () => {
  const input = { customer: "cus_1", returnUrl: "https://example.com" };

  test("POST /v1/billing_portal/sessions: what it sends and what it answers", async () => {
    const out = await createPortalSession(input as any, ctx());
    expect(out).toEqual({ url: "https://billing.stripe.com/p/1" } as any);
    fits(out, createPortalSessionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/billing_portal/sessions");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ customer: "cus_1", return_url: "https://example.com" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createCheckoutSession, { mode: "payment", items: [ { name: "Course", amount: 9900, currency: "BRL" } ], successUrl: "https://example.com/ok", clientReferenceId: "order-42" }, createCheckoutSessionContract, "/v1/checkout/sessions"],
  [findCustomers, { email: "ana@example.com" }, findCustomersContract, "/v1/customers"],
  [createSubscription, { customer: "cus_1", items: [ { price: "price_1", quantity: 2 } ], trialDays: 7 }, createSubscriptionContract, "/v1/subscriptions"],
  [getSubscription, { subscriptionId: "sub_1" }, getSubscriptionContract, "/v1/subscriptions/sub_1"],
  [cancelSubscription, { subscriptionId: "sub_1", when: "now" }, cancelSubscriptionContract, "/v1/subscriptions/sub_1"],
  [createInvoice, { customer: "cus_1", items: [ { description: "Work", amount: 5000, currency: "brl" } ], daysUntilDue: 7 }, createInvoiceContract, "/v1/invoiceitems"],
  [listInvoices, { customer: "cus_1", status: "open" }, listInvoicesContract, "/v1/invoices"],
  [getPayment, { paymentIntentId: "pi_1" }, getPaymentContract, "/v1/payment_intents/pi_1"],
  [listPayments, { createdFrom: 1700000000 }, listPaymentsContract, "/v1/payment_intents"],
  [createPortalSession, { customer: "cus_1", returnUrl: "https://example.com" }, createPortalSessionContract, "/v1/billing_portal/sessions"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [402, "provider_rejected"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "timeout"],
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

  test("a dropped connection: timeout", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("timeout");
  });
});
