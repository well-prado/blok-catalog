// The paddle nodes against the fake Paddle Billing API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { Server } from "node:net";
import { ADDRESS, CUSTOMER, FAKE_KEY, startFakePaddle } from "../fake/server";
import cancelContract from "../nodes/v1/paddle/cancel-subscription/cancel-subscription.contract.json";
import cancelSubscription from "../nodes/v1/paddle/cancel-subscription/cancel-subscription";
import txnContract from "../nodes/v1/paddle/create-transaction/create-transaction.contract.json";
import createTransaction from "../nodes/v1/paddle/create-transaction/create-transaction";
import getContract from "../nodes/v1/paddle/get-subscription/get-subscription.contract.json";
import getSubscription from "../nodes/v1/paddle/get-subscription/get-subscription";
import { baseUrl } from "../nodes/v1/paddle/lib/client.ts";
import webhookContract from "../nodes/v1/paddle/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/paddle/verify-webhook/verify-webhook";

const fake = startFakePaddle();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const WEBHOOK_SECRET = "pdl_ntfset_fakecatalog_secret";
const conn = (over: Record<string, unknown> = {}) => ({ paddle: { apiKey: FAKE_KEY, webhookSecret: WEBHOOK_SECRET, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:checkout", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const retry = (over: Record<string, unknown> = {}) => ctx({ attempt: 2, stepStarts: 2, ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const secret of [FAKE_KEY, WEBHOOK_SECRET]) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("paddle/create-transaction@1", () => {
  const input = { items: [{ priceId: "pri_fakemonthly", quantity: 1 }, { priceId: "pri_fakeseat", quantity: 3 }], customerId: CUSTOMER, addressId: ADDRESS, reference: "order_42" };

  test("creates it for the prices, with the step key in custom_data, and answers the checkout url and total in minor units", async () => {
    const out = await createTransaction(input, ctx());
    const id = fake.transactions[0]!.id;
    expect(out).toEqual({ outcome: "created", id, status: "ready", checkoutUrl: `https://shop.example/pay?_ptxn=${id}`, customerId: CUSTOMER, currency: "USD", totalCents: 2500 });
    fitsContract(out, txnContract);
    const [r] = fake.requests;
    expect(r).toMatchObject({ method: "POST", path: "/transactions" });
    expect(r!.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(r!.headers.get("content-type")).toBe("application/json");
    expect(r!.headers.get("paddle-version")).toBe("1");
    expect(r!.body).toEqual({
      items: [{ price_id: "pri_fakemonthly", quantity: 1 }, { price_id: "pri_fakeseat", quantity: 3 }],
      customer_id: CUSTOMER,
      address_id: ADDRESS,
      custom_data: { reference: "order_42", blok_step_key: "run_1:checkout" },
    });
  });

  test("no customer: a draft, quantity 1 by default, with the currency, discount and checkout url given", async () => {
    const out = await createTransaction({ items: [{ priceId: "pri_fakemonthly" }], currency: "eur", discountId: "dsc_fake1", checkoutUrl: "https://shop.example/checkout" }, ctx());
    expect(out).toMatchObject({ outcome: "created", status: "draft", customerId: null, currency: "EUR", totalCents: 1000 });
    expect(out.checkoutUrl).toStartWith("https://shop.example/checkout?_ptxn=txn_");
    expect(fake.requests[0]!.body).toEqual({
      items: [{ price_id: "pri_fakemonthly", quantity: 1 }],
      currency_code: "EUR",
      discount_id: "dsc_fake1",
      checkout: { url: "https://shop.example/checkout" },
      custom_data: { blok_step_key: "run_1:checkout" },
    });
  });

  test("addressId without customerId: invalid_input, nothing sent", async () => {
    const e = await failure(createTransaction({ items: [{ priceId: "pri_fakemonthly" }], addressId: ADDRESS }, ctx()), txnContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a retried step whose answer was lost finds the transaction the first start made and sends nothing", async () => {
    fake.loseNextAnswer();
    const e = await failure(createTransaction(input, ctx()), txnContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(txnContract.retryable).toContain("upstream_unavailable");
    expect(fake.transactions).toHaveLength(1);
    const again = await createTransaction(input, retry());
    expect(again).toMatchObject({ outcome: "found", id: fake.transactions[0]!.id, status: "ready", totalCents: 2500 });
    expect(fake.transactions).toHaveLength(1);
    const list = fake.requestsTo("/transactions", "GET")[0]!;
    expect(Object.fromEntries(list.query)).toEqual({ order_by: "created_at[DESC]", per_page: "50", customer_id: CUSTOMER });
    expect(fake.requestsTo("/transactions", "POST")).toHaveLength(1);
  });

  test("a retried step finds its own transaction among others, across pages", async () => {
    await createTransaction({ items: [{ priceId: "pri_fakemonthly" }] }, ctx());
    for (let i = 0; i < 60; i++) await createTransaction({ items: [{ priceId: "pri_fakeseat" }] }, ctx({ stepKey: `other:${i}` }));
    fake.requests.length = 0;
    const again = await createTransaction({ items: [{ priceId: "pri_fakemonthly" }] }, retry());
    expect(again).toMatchObject({ outcome: "found", id: fake.transactions[0]!.id });
    expect(fake.requestsTo("/transactions", "GET")).toHaveLength(2);
    expect(fake.requestsTo("/transactions", "GET")[1]!.query.get("after")).toBe(fake.transactions[11]!.id);
  });

  test("a retried step whose full read shows none (the first start never reached Paddle) creates it", async () => {
    await createTransaction({ items: [{ priceId: "pri_fakeseat" }] }, ctx({ stepKey: "other:1" }));
    fake.requests.length = 0;
    const out = await createTransaction(input, retry());
    expect(out.outcome).toBe("created");
    expect(fake.transactions).toHaveLength(2);
    expect(fake.requestsTo("/transactions", "POST")[0]!.body.custom_data.blok_step_key).toBe("run_1:checkout");
  });

  test("a retried step whose read cannot finish (too many transactions) sends nothing: maybe_sent", async () => {
    for (let i = 0; i < 201; i++) await createTransaction({ items: [{ priceId: "pri_fakeseat" }] }, ctx({ stepKey: `other:${i}` }));
    fake.requests.length = 0;
    const out = await createTransaction({ items: [{ priceId: "pri_fakemonthly" }] }, retry());
    expect(out).toEqual({ outcome: "maybe_sent", id: null, status: null, checkoutUrl: null, customerId: null, currency: null, totalCents: null });
    fitsContract(out, txnContract);
    expect(fake.requestsTo("/transactions", "POST")).toHaveLength(0);
    expect(fake.transactions).toHaveLength(201);
  });

  test("a retried step whose read fails: that error, nothing sent", async () => {
    fake.script({ method: "GET", path: "/transactions", status: 429, body: { error: { type: "request_error", code: "too_many_requests", detail: "Too many requests." } } });
    expect((await failure(createTransaction(input, retry()), txnContract)).code).toBe("rate_limited");
    expect(fake.requestsTo("/transactions", "POST")).toHaveLength(0);
  });

  test("an unknown price: not_found, in Paddle's words", async () => {
    const e = await failure(createTransaction({ items: [{ priceId: "pri_nope" }] }, ctx()), txnContract);
    expect(e).toMatchObject({ code: "not_found" });
    expect(e.message).toContain("pri_nope");
  });

  test("a field Paddle refuses: invalid_input naming the field", async () => {
    fake.script({ method: "POST", path: "/transactions", status: 400, body: { error: { type: "request_error", code: "bad_request", detail: "Invalid request.", errors: [{ field: "currency_code", message: "unsupported currency" }] } } });
    const e = await failure(createTransaction(input, ctx()), txnContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("currency_code: unsupported currency");
  });

  test("a timeout is not retryable: Paddle may have made it and takes no key", () => {
    expect(txnContract.retryable).not.toContain("timeout");
  });
});

describe("paddle/get-subscription@1", () => {
  test("answers the subscription in the contract's shape", async () => {
    const sub = fake.addSubscription();
    const out = await getSubscription({ id: sub.id }, ctx());
    expect(out).toEqual({
      id: sub.id,
      status: "active",
      customerId: CUSTOMER,
      currency: "USD",
      nextBilledAt: "2027-01-20T12:00:00Z",
      canceledAt: null,
      currentPeriod: { startsAt: "2026-12-20T12:00:00Z", endsAt: "2027-01-20T12:00:00Z" },
      scheduledChange: null,
      items: [{ priceId: "pri_fakemonthly", quantity: 1, status: "active" }],
    });
    fitsContract(out, getContract);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: `/subscriptions/${sub.id}` });
  });

  test("an unknown subscription: not_found", async () => {
    expect((await failure(getSubscription({ id: "sub_nope" }, ctx()), getContract)).code).toBe("not_found");
  });
});

describe("paddle/cancel-subscription@1", () => {
  test("by default at the end of the period: a scheduled cancel", async () => {
    const sub = fake.addSubscription();
    const out = await cancelSubscription({ id: sub.id }, ctx());
    expect(out).toMatchObject({ id: sub.id, status: "active", scheduledChange: { action: "cancel", effectiveAt: "2027-01-20T12:00:00Z", resumeAt: null } });
    fitsContract(out, cancelContract);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ method: "POST", path: `/subscriptions/${sub.id}/cancel`, body: { effective_from: "next_billing_period" } });
  });

  test("immediately: canceled now", async () => {
    const sub = fake.addSubscription();
    const out = await cancelSubscription({ id: sub.id, effectiveFrom: "immediately" }, ctx());
    expect(out).toMatchObject({ status: "canceled", scheduledChange: null, nextBilledAt: null, currentPeriod: null });
    expect(out.canceledAt).toBeString();
    expect(fake.requests[0]!.body).toEqual({ effective_from: "immediately" });
  });

  test("a retried step whose cancel went through reads it and sends nothing again", async () => {
    for (const effectiveFrom of ["next_billing_period", "immediately"] as const) {
      const sub = fake.addSubscription();
      fake.loseNextAnswer();
      expect((await failure(cancelSubscription({ id: sub.id, effectiveFrom }, ctx()), cancelContract)).code).toBe("upstream_unavailable");
      fake.requests.length = 0;
      const again = await cancelSubscription({ id: sub.id, effectiveFrom }, retry());
      expect(again.id).toBe(sub.id);
      expect(fake.requests.map((r) => r.method)).toEqual(["GET"]);
    }
  });

  test("a retried step whose first start never reached Paddle reads, then cancels", async () => {
    const sub = fake.addSubscription();
    const out = await cancelSubscription({ id: sub.id, effectiveFrom: "immediately" }, retry());
    expect(out.status).toBe("canceled");
    expect(fake.requests.map((r) => r.method)).toEqual(["GET", "POST"]);
  });

  test("a retried immediate cancel on a subscription with only a scheduled cancel still cancels it now", async () => {
    const sub = fake.addSubscription({ scheduled_change: { action: "cancel", effective_at: "2027-01-20T12:00:00Z", resume_at: null } });
    fake.script({ method: "POST", path: "/subscriptions/*/cancel", status: 200, body: { data: { ...sub, status: "canceled", scheduled_change: null, canceled_at: "2026-12-20T12:05:00Z" } } });
    const out = await cancelSubscription({ id: sub.id, effectiveFrom: "immediately" }, retry());
    expect(out.status).toBe("canceled");
    expect(fake.requests.map((r) => r.method)).toEqual(["GET", "POST"]);
  });

  test("a subscription already canceled (a first start): conflict", async () => {
    const sub = fake.addSubscription({ status: "canceled", canceled_at: "2026-12-01T00:00:00Z" });
    const e = await failure(cancelSubscription({ id: sub.id }, ctx()), cancelContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("subscription_update_when_canceled");
  });

  test("another change already pending: conflict", async () => {
    const sub = fake.addSubscription({ scheduled_change: { action: "pause", effective_at: "2027-01-20T12:00:00Z", resume_at: null } });
    expect((await failure(cancelSubscription({ id: sub.id }, ctx()), cancelContract)).code).toBe("conflict");
  });

  test("an unknown subscription: not_found (on a first start and on a retry)", async () => {
    expect((await failure(cancelSubscription({ id: "sub_nope" }, ctx()), cancelContract)).code).toBe("not_found");
    expect((await failure(cancelSubscription({ id: "sub_nope" }, retry()), cancelContract)).code).toBe("not_found");
  });
});

describe("errors", () => {
  const get = (c = ctx()) => getSubscription({ id: "sub_fake1" }, c);
  const scripted: [number, string, string][] = [
    [400, "bad_request", "invalid_input"],
    [401, "authentication_malformed", "unauthorized"],
    [403, "authentication_malformed", "unauthorized"],
    [403, "invalid_token", "unauthorized"],
    [403, "forbidden", "forbidden"],
    [404, "not_found", "not_found"],
    [429, "too_many_requests", "rate_limited"],
    [500, "internal_error", "upstream_unavailable"],
    [503, "service_unavailable", "upstream_unavailable"],
  ];
  for (const [status, code, want] of scripted)
    test(`HTTP ${status} ${code}: ${want}`, async () => {
      fake.script({ path: "/subscriptions/*", status, body: { error: { type: status >= 500 ? "api_error" : "request_error", code, detail: "detail text" }, meta: { request_id: "r" } } });
      const e = await failure(get(), getContract);
      expect(e.code).toBe(want);
    });

  test("a 409 on a write: conflict", async () => {
    fake.script({ path: "/subscriptions/*/cancel", status: 409, body: { error: { type: "request_error", code: "conflict", detail: "Conflict." } } });
    expect((await failure(cancelSubscription({ id: "sub_fake1" }, ctx()), cancelContract)).code).toBe("conflict");
  });

  test("a wrong key: unauthorized, and the message carries no part of it", async () => {
    const e = await failure(get(ctx({ connections: conn({ apiKey: "pdl_live_apikey_wrongwrongwrong" }) })), getContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrongwrong");
  });

  test("no apiKey in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(get(ctx({ connections: { paddle: { apiBase: fake.url } } })), getContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unreadable 2xx: upstream_unavailable", async () => {
    fake.script({ path: "/subscriptions/*", status: 200 });
    expect((await failure(get(), getContract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/subscriptions/*", drop: true, times: 2 });
    expect((await failure(get(), getContract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(get(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), getContract)).code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout", async () => {
    const silent = new Server((s) => void s);
    await new Promise<void>((r) => silent.listen(0, "127.0.0.1", r));
    try {
      const c = ctx({ connections: conn({ apiBase: `http://127.0.0.1:${(silent.address() as any).port}`, timeoutMs: 200 }) });
      expect((await failure(get(c), getContract)).code).toBe("timeout");
      expect((await failure(createTransaction({ items: [{ priceId: "pri_fakemonthly" }] }, c), txnContract)).code).toBe("timeout");
    } finally {
      silent.close();
    }
  });

  test("sandbox picks Paddle's sandbox host when no apiBase is set", () => {
    expect(baseUrl({ sandbox: true })).toBe("https://sandbox-api.paddle.com");
    expect(baseUrl({ sandbox: "true" })).toBe("https://sandbox-api.paddle.com");
    expect(baseUrl({})).toBe("https://api.paddle.com");
    expect(baseUrl({ sandbox: true, apiBase: "http://x.test/" })).toBe("http://x.test");
  });
});

describe("paddle/verify-webhook@1", () => {
  const event = JSON.stringify({ event_id: "evt_01fake", event_type: "transaction.completed", occurred_at: "2026-12-20T12:00:00.000Z", notification_id: "ntf_01fake", data: { id: "txn_01fake", status: "completed" } });
  const now = () => Math.floor(Date.now() / 1000);
  const sign = (payload: string, ts = now(), secret = WEBHOOK_SECRET) => createHmac("sha256", secret).update(`${ts}:${payload}`).digest("hex");
  const header = (payload = event, ts = now(), secret = WEBHOOK_SECRET) => `ts=${ts};h1=${sign(payload, ts, secret)}`;

  // The request's headers as a route hands them over: Paddle-Signature when given, beside one the node ignores.
  const hdr = (signature: string | null) => (signature === null ? { "content-type": "application/json" } : { "content-type": "application/json", "paddle-signature": signature });

  test("a signed event: valid, with its id, type, time and object", async () => {
    const out = await verifyWebhook({ rawBody: event, headers: hdr(header()) }, ctx());
    expect(out).toEqual({ valid: true, event: JSON.parse(event), eventId: "evt_01fake", type: "transaction.completed", occurredAt: "2026-12-20T12:00:00.000Z", notificationId: "ntf_01fake", objectId: "txn_01fake" });
    fitsContract(out, webhookContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("any h1 that matches is enough (a secret being rotated)", async () => {
    const ts = now();
    expect((await verifyWebhook({ rawBody: event, headers: hdr(`ts=${ts};h1=${sign(event, ts, "pdl_ntfset_old")};h1=${sign(event, ts)}`) }, ctx())).valid).toBe(true);
  });

  test("a signed body that is not JSON: valid, nothing read from it", async () => {
    expect(await verifyWebhook({ rawBody: "plain", headers: hdr(header("plain")) }, ctx())).toMatchObject({ valid: true, event: null, eventId: null, objectId: null });
  });

  const bad: [string, () => string, () => string | null][] = [
    ["another secret", () => event, () => header(event, now(), "pdl_ntfset_other")],
    ["a changed body", () => event.replace("evt_01fake", "evt_02fake"), () => header()],
    ["a body re-serialized with other whitespace", () => JSON.stringify(JSON.parse(event), null, 1), () => header()],
    ["a timestamp older than the tolerance", () => event, () => header(event, now() - 301)],
    ["a timestamp from the future past the tolerance", () => event, () => header(event, now() + 301)],
    ["no h1", () => event, () => `ts=${now()}`],
    ["no ts", () => event, () => `h1=${sign(event)}`],
    ["a short h1", () => event, () => `ts=${now()};h1=abc`],
    ["Stripe's separators", () => event, () => `t=${now()},v1=${sign(event)}`],
    ["an empty header", () => event, () => ""],
    ["no header", () => event, () => null],
  ];
  for (const [what, payload, signature] of bad)
    test(`${what}: invalid_signature`, async () => {
      expect((await failure(verifyWebhook({ rawBody: payload(), headers: hdr(signature()) }, ctx()), webhookContract)).code).toBe("invalid_signature");
    });

  test("the header in any case, or given as a list, is read", async () => {
    expect((await verifyWebhook({ rawBody: event, headers: { "Paddle-Signature": header() } }, ctx())).valid).toBe(true);
    expect((await verifyWebhook({ rawBody: event, headers: { "PADDLE-SIGNATURE": [header()] } }, ctx())).valid).toBe(true);
  });

  test("toleranceSeconds widens the window", async () => {
    const ts = now() - 600;
    expect((await verifyWebhook({ rawBody: event, headers: hdr(header(event, ts)), toleranceSeconds: 900 }, ctx())).valid).toBe(true);
  });

  test("no webhookSecret in the connection: unauthorized", async () => {
    expect((await failure(verifyWebhook({ rawBody: event, headers: hdr(header()) }, ctx({ connections: { paddle: { apiKey: FAKE_KEY } } })), webhookContract)).code).toBe("unauthorized");
  });
});
