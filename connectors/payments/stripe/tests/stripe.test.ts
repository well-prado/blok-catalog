// The stripe nodes against the fake Stripe API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { FAKE_CREATED, FAKE_KEY, PM_OK, startFakeStripe } from "../fake/server";
import customerContract from "../nodes/v1/stripe/create-customer/create-customer.contract.json";
import createCustomer from "../nodes/v1/stripe/create-customer/create-customer";
import intentContract from "../nodes/v1/stripe/create-payment-intent/create-payment-intent.contract.json";
import createPaymentIntent from "../nodes/v1/stripe/create-payment-intent/create-payment-intent";
import refundContract from "../nodes/v1/stripe/refund/refund.contract.json";
import refund from "../nodes/v1/stripe/refund/refund";
import wholeContract from "../nodes/v2/stripe/refund/refund.contract.json";
import refundV2 from "../nodes/v2/stripe/refund/refund";
import webhookContract from "../nodes/v1/stripe/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/stripe/verify-webhook/verify-webhook";

const fake = startFakeStripe();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const WEBHOOK_SECRET = "whsec_fake_catalog_secret";
const conn = (over: Record<string, unknown> = {}) => ({ stripe: { secretKey: FAKE_KEY, webhookSecret: WEBHOOK_SECRET, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:pay",
  attempt: 1,
  stepStarts: 1,
  connections: conn(),
  ...over,
});
const form = (i = 0) => new URLSearchParams(fake.requests[i]!.body as string);

// The thrown error, checked for a code its contract declares, retryable as it says, and never carrying a secret.
async function failure(p: Promise<unknown>, contract: { errors: string[]; retryable?: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe((contract.retryable ?? []).includes(e.code));
  for (const secret of [FAKE_KEY, FAKE_KEY.slice(0, 8), WEBHOOK_SECRET]) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

// A succeeded payment intent to refund, made through the fake as a browser would (Stripe.js confirm).
async function paidIntent(amount = 5000) {
  const pi = await createPaymentIntent({ amount, currency: "usd" }, ctx({ stepKey: `run_setup:${amount}:${Math.random()}` }));
  await fetch(`${fake.url}/v1/payment_intents/${pi.paymentIntentId}/confirm`, {
    method: "POST",
    headers: { authorization: `Bearer ${FAKE_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: `payment_method=${PM_OK}`,
  });
  fake.requests.length = 0;
  return pi.paymentIntentId;
}

describe("stripe/create-customer@1", () => {
  test("creates the customer once, form-encoded, with the step key as Idempotency-Key", async () => {
    const out = await createCustomer({ email: "ana@example.com", name: "Ana", metadata: { userId: "u_1" } }, ctx({ stepKey: "run_1:customer" }));
    expect(out).toEqual({ customerId: "cus_fake000001", email: "ana@example.com", name: "Ana", created: FAKE_CREATED });
    fitsContract(out, customerContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/v1/customers" });
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(r.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(r.headers.get("idempotency-key")).toBe("run_1:customer");
    expect(Object.fromEntries(form())).toEqual({ email: "ana@example.com", name: "Ana", "metadata[userId]": "u_1" });
  });

  test("a retried step answers the same customer and Stripe keeps one", async () => {
    const first = await createCustomer({ email: "ana@example.com" }, ctx());
    const again = await createCustomer({ email: "ana@example.com" }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toEqual(first);
    expect(fake.customers.size).toBe(1);
  });
});

describe("stripe/create-payment-intent@1", () => {
  test("creates it in minor units with metadata and automatic payment methods, keyed by the step", async () => {
    const { customerId } = await createCustomer({ email: "ana@example.com" }, ctx({ stepKey: "run_1:customer" }));
    const out = await createPaymentIntent({ amount: 4990, currency: "brl", customer: customerId, description: "Order 42", metadata: { order: "42" } }, ctx());
    expect(out).toEqual({
      paymentIntentId: "pi_fake000002",
      status: "requires_payment_method",
      amount: 4990,
      currency: "brl",
      clientSecret: "pi_fake000002_secret_fake",
      customer: customerId,
    });
    fitsContract(out, intentContract);
    expect(fake.requests[1]!.headers.get("idempotency-key")).toBe("run_1:pay");
    expect(Object.fromEntries(form(1))).toEqual({
      amount: "4990",
      currency: "brl",
      customer: customerId,
      description: "Order 42",
      "metadata[order]": "42",
      "automatic_payment_methods[enabled]": "true",
    });
  });

  test("automaticPaymentMethods false sends none", async () => {
    await createPaymentIntent({ amount: 1000, currency: "usd", automaticPaymentMethods: false }, ctx());
    expect(Object.fromEntries(form())).toEqual({ amount: "1000", currency: "usd" });
  });

  test("a retried create (same stepKey, stepStarts 2) never makes a second payment intent", async () => {
    fake.loseNextAnswer(); // the first start reaches Stripe, which creates it; the answer is lost
    const e = await failure(createPaymentIntent({ amount: 4990, currency: "usd" }, ctx()), intentContract);
    expect(e.code).toBe("timeout");
    expect(intentContract.retryable).toContain("timeout");
    expect(fake.intents.size).toBe(1);

    const again = await createPaymentIntent({ amount: 4990, currency: "usd" }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again.paymentIntentId).toBe([...fake.intents.keys()][0]!);
    expect(fake.intents.size).toBe(1); // Stripe replayed the first answer for the same key
    expect(fake.requests.map((r) => r.headers.get("idempotency-key"))).toEqual(["run_1:pay", "run_1:pay"]);
  });

  test("outside a run (no stepKey) it sends no Idempotency-Key", async () => {
    await createPaymentIntent({ amount: 1000, currency: "usd" }, ctx({ stepKey: null, stepStarts: null }));
    expect(fake.requests[0]!.headers.has("idempotency-key")).toBe(false);
  });

  test("no secretKey in the connection: unauthorized, nothing sent", async () => {
    const e = await failure(createPaymentIntent({ amount: 1000, currency: "usd" }, ctx({ connections: { stripe: { apiBase: fake.url } } })), intentContract);
    expect(e.code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("stripe/refund@1", () => {
  test("refunds part of a payment intent, keyed by the step", async () => {
    const pi = await paidIntent(5000);
    const out = await refund({ paymentIntent: pi, amount: 1500, reason: "requested_by_customer" }, ctx({ stepKey: "run_2:refund" }));
    expect(out).toMatchObject({ status: "succeeded", provider: "stripe", amount: 1500, currency: "usd", paymentIntent: pi });
    expect(out.id).toBe(out.refundId);
    expect(out.refundId).toStartWith("re_");
    expect(out.charge).toStartWith("ch_");
    fitsContract(out, refundContract);
    expect(fake.requests[0]!.headers.get("idempotency-key")).toBe("run_2:refund");
    expect(Object.fromEntries(form())).toEqual({ payment_intent: pi, amount: "1500", reason: "requested_by_customer" });
  });

  test("refunds a charge in full", async () => {
    const pi = await paidIntent(5000);
    const charge = fake.intents.get(pi)!.latest_charge;
    const out = await refund({ charge }, ctx({ stepKey: "run_2:refund" }));
    expect(out).toMatchObject({ amount: 5000, charge, paymentIntent: pi });
    expect(Object.fromEntries(form())).toEqual({ charge });
  });

  test("payment/refund@1 names: id (a pi_ or ch_) and amountCents", async () => {
    const pi = await paidIntent(5000);
    const out = await refund({ id: pi, amountCents: 700 }, ctx({ stepKey: "run_3:refund" }));
    expect(out).toMatchObject({ provider: "stripe", amount: 700, paymentIntent: pi });
    expect(Object.fromEntries(form())).toEqual({ payment_intent: pi, amount: "700" });
    const charge = fake.intents.get(pi)!.latest_charge;
    fake.requests.length = 0;
    await refund({ id: charge, amountCents: 300 }, ctx({ stepKey: "run_4:refund" }));
    expect(Object.fromEntries(form())).toEqual({ charge, amount: "300" });
  });

  test("an id that is neither a PaymentIntent nor a charge: invalid_input, nothing sent", async () => {
    const e = await failure(refund({ id: "cus_1" }, ctx()), refundContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a retried refund (stepStarts 2) never refunds twice", async () => {
    const pi = await paidIntent(5000);
    const first = await refund({ paymentIntent: pi, amount: 1000 }, ctx({ stepKey: "run_2:refund" }));
    const again = await refund({ paymentIntent: pi, amount: 1000 }, ctx({ stepKey: "run_2:refund", attempt: 2, stepStarts: 2 }));
    expect(again).toEqual(first);
    expect(fake.refunds.size).toBe(1);
  });

  test("an unknown payment intent: not_found", async () => {
    const e = await failure(refund({ paymentIntent: "pi_missing" }, ctx()), refundContract);
    expect(e).toMatchObject({ code: "not_found", message: "No such payment_intent: 'pi_missing'" });
  });

  test("more than is left to refund: invalid_input, in Stripe's words", async () => {
    const pi = await paidIntent(5000);
    const e = await failure(refund({ paymentIntent: pi, amount: 9000 }, ctx()), refundContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("greater than unrefunded amount");
  });
});

describe("errors", () => {
  const create = (c = ctx()) => createPaymentIntent({ amount: 1000, currency: "usd" }, c);

  test("an amount under Stripe's minimum: invalid_input, with Stripe's code", async () => {
    const e = await failure(createPaymentIntent({ amount: 10, currency: "usd" }, ctx()), intentContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("amount_too_small");
  });

  test("an unknown customer: not_found", async () => {
    const e = await failure(createPaymentIntent({ amount: 1000, currency: "usd", customer: "cus_missing" }, ctx()), intentContract);
    expect(e).toMatchObject({ code: "not_found", message: "No such customer: 'cus_missing'" });
  });

  test("the same key with other parameters: conflict (Stripe's idempotency_error)", async () => {
    await create();
    const e = await failure(createPaymentIntent({ amount: 2000, currency: "usd" }, ctx({ stepStarts: 2 })), intentContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("idempotency_error");
  });

  test("a wrong key: unauthorized, and the message carries no part of any key", async () => {
    const e = await failure(create(ctx({ connections: conn({ secretKey: "sk_test_wrong_key_123456" }) })), intentContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("sk_test_");
    expect(e.message).not.toContain("3456");
  });

  test("402 card_declined: provider_rejected, with the decline code", async () => {
    fake.script({
      path: "/v1/payment_intents",
      status: 402,
      body: { error: { type: "card_error", code: "card_declined", decline_code: "insufficient_funds", message: "Your card has insufficient funds." } },
    });
    const e = await failure(create(), intentContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toBe("Your card has insufficient funds. (card_declined/insufficient_funds)");
  });

  test("409, the same key still running: timeout (retry reads its answer)", async () => {
    fake.script({
      path: "/v1/payment_intents",
      status: 409,
      body: { error: { type: "idempotency_error", code: "idempotency_key_in_use", message: "There is currently another in-progress request using this Stripe-Idempotent-Key." } },
    });
    expect((await failure(create(), intentContract)).code).toBe("timeout");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/v1/payment_intents", status: 429, body: { error: { type: "rate_limit_error", message: "Too many requests." } } });
    expect((await failure(create(), intentContract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable, retryable with the same key", async () => {
    fake.script({ path: "/v1/payment_intents", status: 500, body: { error: { type: "api_error", message: "An unknown error occurred" } } });
    const e = await failure(create(), intentContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("retry");
  });

  test("a dropped connection: timeout (it may have acted)", async () => {
    fake.script({ path: "/v1/payment_intents", drop: true });
    expect((await failure(create(), intentContract)).code).toBe("timeout");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await failure(create(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), intentContract);
    expect(e.code).toBe("upstream_unavailable");
  });
});

describe("stripe/verify-webhook@1", () => {
  const event = JSON.stringify({ id: "evt_1", object: "event", type: "payment_intent.succeeded", created: FAKE_CREATED, livemode: false, data: { object: { id: "pi_1", object: "payment_intent" } } });
  const now = () => Math.floor(Date.now() / 1000);
  const sign = (payload: string, t = now(), secret = WEBHOOK_SECRET) => createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const header = (payload = event, t = now(), secret = WEBHOOK_SECRET) => `t=${t},v1=${sign(payload, t, secret)},v0=${"0".repeat(64)}`;

  test("a signed event: verified, with its id, type and object", async () => {
    const out = await verifyWebhook({ payload: event, signature: header() }, ctx());
    expect(out).toEqual({ verified: true, valid: true, event: JSON.parse(event), eventId: "evt_1", type: "payment_intent.succeeded", created: FAKE_CREATED, livemode: false, objectId: "pi_1" });
    fitsContract(out, webhookContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("any v1 that matches is enough (Stripe sends one per secret while a secret rolls)", async () => {
    const t = now();
    const out = await verifyWebhook({ payload: event, signature: `t=${t},v1=${sign(event, t, "whsec_old")},v1=${sign(event, t)}` }, ctx());
    expect(out.verified).toBe(true);
  });

  // [what, the payload given, the header given]
  const bad: [string, () => string, () => string][] = [
    ["another secret", () => event, () => header(event, now(), "whsec_other")],
    ["a changed body", () => event.replace("evt_1", "evt_2"), () => header()],
    ["a timestamp older than the tolerance", () => event, () => header(event, now() - 301)],
    ["a timestamp from the future past the tolerance", () => event, () => header(event, now() + 301)],
    ["no v1", () => event, () => `t=${now()},v0=${sign(event)}`],
    ["no timestamp", () => event, () => `v1=${sign(event)}`],
    ["a short v1", () => event, () => `t=${now()},v1=abc`],
    ["an empty header", () => event, () => ""],
  ];
  for (const [what, payload, signature] of bad) {
    test(`${what}: invalid_signature`, async () => {
      const e = await failure(verifyWebhook({ payload: payload(), signature: signature() }, ctx()), webhookContract);
      expect(e.code).toBe("invalid_signature");
    });
  }

  test("a missing header: invalid_signature", async () => {
    expect((await failure(verifyWebhook({ payload: event, signature: null }, ctx()), webhookContract)).code).toBe("invalid_signature");
  });

  test("toleranceSeconds widens the window", async () => {
    const t = now() - 600;
    expect((await verifyWebhook({ payload: event, signature: header(event, t), toleranceSeconds: 900 }, ctx())).verified).toBe(true);
  });

  test("payment/verify-webhook@1 names: headers (any case) and rawBody", async () => {
    const out = await verifyWebhook({ headers: { "Stripe-Signature": header() }, rawBody: event }, ctx());
    expect(out).toMatchObject({ valid: true, eventId: "evt_1", event: { id: "evt_1" } });
    const e = await failure(verifyWebhook({ headers: {}, rawBody: event }, ctx()), webhookContract);
    expect(e.code).toBe("invalid_signature");
  });

  test("no webhookSecret in the connection: unauthorized", async () => {
    const e = await failure(verifyWebhook({ payload: event, signature: header() }, ctx({ connections: { stripe: { secretKey: FAKE_KEY } } })), webhookContract);
    expect(e.code).toBe("unauthorized");
  });
});

describe("stripe/refund@2", () => {
  async function paidOne() {
    return { id: await paidIntent(5000) };
  }

  test("no amount and no full, as a misspelled template leaves it: refused, nothing sent", async () => {
    const one = await paidOne();
    fake.requests.length = 0;
    for (const amount of [{}, { amountCents: 1050, full: true }, { full: false }, { amountCents: null, full: true }, { amountCents: "" }, { amountCents: 0 }])
      expect((await failure(refundV2({ ...one, ...amount } as any, ctx()), wholeContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("full: true refunds all that is left", async () => {
    const out = await refundV2({ ...(await paidOne()), full: true }, ctx({ stepKey: "run_9:refund" }));
    expect(out).toMatchObject({ amount: 5000, status: "succeeded" });
    fitsContract(out, wholeContract);
  });

  test("amountCents refunds that much", async () => {
    expect(await refundV2({ ...(await paidOne()), amountCents: 1050 }, ctx({ stepKey: "run_9:refund" }))).toMatchObject({ amount: 1050 });
  });
});
