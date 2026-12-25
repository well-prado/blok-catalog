// The paypal nodes against the fake PayPal API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FAKE_WEBHOOK_ID, fakeTransmissionSig, startFakePayPal } from "../fake/server";
import captureContract from "../nodes/v1/paypal/capture-order/capture-order.contract.json";
import captureOrder from "../nodes/v1/paypal/capture-order/capture-order";
import orderContract from "../nodes/v1/paypal/create-order/create-order.contract.json";
import createOrder from "../nodes/v1/paypal/create-order/create-order";
import { clearTokenCache, requestId, toCents, toValue } from "../nodes/v1/paypal/lib/client.ts";
import refundContract from "../nodes/v1/paypal/refund/refund.contract.json";
import refund from "../nodes/v1/paypal/refund/refund";
import wholeContract from "../nodes/v2/paypal/refund/refund.contract.json";
import refundV2 from "../nodes/v2/paypal/refund/refund";
import webhookContract from "../nodes/v1/paypal/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/paypal/verify-webhook/verify-webhook";

const fake = startFakePayPal();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  clearTokenCache();
});

const conn = (over: Record<string, unknown> = {}) => ({
  paypal: { clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, webhookId: FAKE_WEBHOOK_ID, apiBase: fake.url, ...over },
});
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:pay", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const api = () => fake.requests.filter((r) => r.path !== "/v1/oauth2/token");
const tokenCalls = () => fake.requestsTo("/v1/oauth2/token").length;

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const secret of [FAKE_CLIENT_SECRET, "A21AA_fake_token", Buffer.from(`${FAKE_CLIENT_ID}:${FAKE_CLIENT_SECRET}`).toString("base64")])
    expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

// An order the buyer approved and the shop captured, ready to refund.
async function captured(amountCents = 5000, currency = "USD") {
  const o = await createOrder({ amountCents, currency }, ctx({ stepKey: `setup:${Math.random()}` }));
  fake.approve(o.id);
  const c = await captureOrder({ orderId: o.id }, ctx({ stepKey: `setup:${Math.random()}` }));
  fake.requests.length = 0;
  return c;
}

describe("money: minor units to PayPal's decimal string and back", () => {
  const cases: [number, string, string][] = [
    [4990, "USD", "49.90"],
    [1, "USD", "0.01"],
    [100, "EUR", "1.00"],
    [99999999999, "BRL", "999999999.99"],
    [1000, "JPY", "1000"],
    [150000, "HUF", "1500"],
    [7000, "TWD", "70"],
  ];
  for (const [cents, cur, value] of cases)
    test(`${cents} ${cur} is "${value}" and back`, () => {
      expect(toValue(cents, cur)).toBe(value);
      expect(toCents(value, cur)).toBe(cents);
    });

  test("HUF and TWD with a fraction of a unit: invalid_input (PayPal takes no decimals there)", () => {
    for (const cur of ["HUF", "TWD"]) expect(() => toValue(150050, cur)).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });

  test("an amount PayPal answers in a shape it should not: null, never a guess", () => {
    for (const v of ["1.234", "-1.00", "1e3", "", "abc", "1.5.0"]) expect(toCents(v, "USD")).toBeNull();
    expect(toCents("1.5", "USD")).toBe(150);
    expect(toCents("10.5", "JPY")).toBeNull();
    expect(toCents("1500.00", "HUF")).toBe(150000);
  });

  test("a step key too long for a header becomes a fixed digest of it", () => {
    expect(requestId("run_1:pay")).toBe("run_1:pay");
    const long = "r".repeat(200);
    expect(requestId(long)).toMatch(/^blok-[0-9a-f]{64}$/);
    expect(requestId(long)).toBe(requestId(long));
  });
});

describe("paypal/create-order@1", () => {
  test("creates a CAPTURE order with the exact decimal amount, keyed by the step, and answers the approve link", async () => {
    const out = await createOrder({ amountCents: 4990, currency: "usd", description: "Order 42", customId: "order_42", invoiceId: "inv_42" }, ctx());
    expect(out).toEqual({
      id: "ORDER0000000000002",
      status: "CREATED",
      approveUrl: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER0000000000002",
      amountCents: 4990,
      currency: "USD",
    });
    fitsContract(out, orderContract);
    const [r] = api();
    expect(r).toMatchObject({ method: "POST", path: "/v2/checkout/orders" });
    expect(r!.headers.get("paypal-request-id")).toBe("run_1:pay");
    expect(r!.headers.get("authorization")).toMatch(/^Bearer A21AA_fake_token_/);
    expect(r!.headers.get("content-type")).toBe("application/json");
    expect(r!.headers.get("prefer")).toBe("return=representation");
    expect(r!.body).toEqual({
      intent: "CAPTURE",
      purchase_units: [{ amount: { currency_code: "USD", value: "49.90" }, description: "Order 42", custom_id: "order_42", invoice_id: "inv_42" }],
    });
  });

  test("the OAuth2 token is asked with client_credentials and Basic auth", async () => {
    await createOrder({ amountCents: 100, currency: "USD" }, ctx());
    const [t] = fake.requestsTo("/v1/oauth2/token");
    expect(t!.method).toBe("POST");
    expect(t!.headers.get("authorization")).toBe("Basic " + Buffer.from(`${FAKE_CLIENT_ID}:${FAKE_CLIENT_SECRET}`).toString("base64"));
    expect(t!.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(t!.body).toBe("grant_type=client_credentials");
  });

  test("with returnUrl: payment_source.paypal.experience_context, and the payer-action link", async () => {
    const out = await createOrder(
      { amountCents: 1000, currency: "EUR", returnUrl: "https://shop.example/ok", cancelUrl: "https://shop.example/cancel", brandName: "Shop", referenceId: "cart_1" },
      ctx(),
    );
    expect(out.status).toBe("PAYER_ACTION_REQUIRED");
    expect(out.approveUrl).toBe(`https://www.sandbox.paypal.com/checkoutnow?token=${out.id}`);
    expect(api()[0]!.body).toEqual({
      intent: "CAPTURE",
      purchase_units: [{ reference_id: "cart_1", amount: { currency_code: "EUR", value: "10.00" } }],
      payment_source: { paypal: { experience_context: { return_url: "https://shop.example/ok", cancel_url: "https://shop.example/cancel", brand_name: "Shop", user_action: "PAY_NOW" } } },
    });
  });

  test("JPY is sent in whole yen", async () => {
    const out = await createOrder({ amountCents: 1500, currency: "JPY" }, ctx());
    expect(api()[0]!.body.purchase_units[0].amount).toEqual({ currency_code: "JPY", value: "1500" });
    expect(out.amountCents).toBe(1500);
  });

  test("HUF with a fraction of a forint: invalid_input before anything is sent", async () => {
    const e = await failure(createOrder({ amountCents: 150050, currency: "HUF" }, ctx()), orderContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a retried step whose first answer was lost answers the same order: PayPal keeps one", async () => {
    fake.loseNextAnswer();
    const e = await failure(createOrder({ amountCents: 4990, currency: "USD" }, ctx()), orderContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(orderContract.retryable).toContain(e.code);
    expect(fake.orders.size).toBe(1);
    const again = await createOrder({ amountCents: 4990, currency: "USD" }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again.id).toBe([...fake.orders.keys()][0]!);
    expect(fake.orders.size).toBe(1);
    expect(api().map((r) => r.headers.get("paypal-request-id"))).toEqual(["run_1:pay", "run_1:pay"]);
  });

  test("outside a run (no stepKey) a fresh PayPal-Request-Id is sent on each call", async () => {
    await createOrder({ amountCents: 100, currency: "USD" }, ctx({ stepKey: null, stepStarts: null }));
    await createOrder({ amountCents: 100, currency: "USD" }, ctx({ stepKey: null, stepStarts: null }));
    const ids = api().map((r) => r.headers.get("paypal-request-id"));
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[0]).not.toBe(ids[1]);
    expect(fake.orders.size).toBe(2);
  });
});

describe("the OAuth2 token", () => {
  const create = (c = ctx()) => createOrder({ amountCents: 100, currency: "USD" }, c);

  test("is asked once and reused by every node on the same connection", async () => {
    await create();
    await create(ctx({ stepKey: "run_1:b" }));
    const o = await create(ctx({ stepKey: "run_1:c" }));
    fake.approve(o.id);
    await captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:d" }));
    expect(tokenCalls()).toBe(1);
  });

  test("concurrent first calls share one token request", async () => {
    await Promise.all([1, 2, 3].map((i) => create(ctx({ stepKey: `run_1:${i}` }))));
    expect(tokenCalls()).toBe(1);
  });

  test("another connection (another client or base) gets its own token", async () => {
    await create();
    await create(ctx({ connections: conn({ apiBase: fake.url + "/" }) }));
    expect(tokenCalls()).toBe(1); // the same base, a trailing slash aside
    await create(ctx({ connections: conn({ clientId: "other-client" }) })).catch(() => null);
    expect(tokenCalls()).toBe(2);
  });

  test("a token near its expiry is asked again", async () => {
    fake.setTokenTtl(30); // under the 60 s margin
    await create();
    await create(ctx({ stepKey: "run_1:b" }));
    expect(tokenCalls()).toBe(2);
  });

  test("a cached token PayPal no longer takes: a new token, the same request sent once more with the same PayPal-Request-Id", async () => {
    await create(ctx({ stepKey: "run_1:a" }));
    fake.expireTokens();
    const out = await create(ctx({ stepKey: "run_1:b" }));
    expect(out.id).toStartWith("ORDER");
    expect(tokenCalls()).toBe(2);
    expect(api().map((r) => r.headers.get("paypal-request-id"))).toEqual(["run_1:a", "run_1:b", "run_1:b"]);
  });

  test("a failed token request is not cached", async () => {
    fake.script({ path: "/v1/oauth2/token", status: 503, body: { name: "INTERNAL_SERVICE_ERROR" } });
    expect((await failure(create(), orderContract)).code).toBe("upstream_unavailable");
    await create();
    expect(tokenCalls()).toBe(2);
  });

  test("wrong client credentials: unauthorized, and the message carries no credential", async () => {
    const e = await failure(create(ctx({ connections: conn({ clientSecret: "wrong-secret-value" }) })), orderContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-secret-value");
    expect(api()).toHaveLength(0);
  });

  test("no clientId or clientSecret in the connection: unauthorized, nothing sent", async () => {
    for (const missing of [{ clientId: undefined }, { clientSecret: "" }]) {
      const e = await failure(create(ctx({ connections: conn(missing) })), orderContract);
      expect(e.code).toBe("unauthorized");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("sandbox picks PayPal's sandbox host when no apiBase is set", async () => {
    const { baseUrl } = await import("../nodes/v1/paypal/lib/client.ts");
    expect(baseUrl({ sandbox: true })).toBe("https://api-m.sandbox.paypal.com");
    expect(baseUrl({ sandbox: "true" })).toBe("https://api-m.sandbox.paypal.com");
    expect(baseUrl({})).toBe("https://api-m.paypal.com");
    expect(baseUrl({ sandbox: "false" })).toBe("https://api-m.paypal.com");
    expect(baseUrl({ sandbox: true, apiBase: "http://x.test/" })).toBe("http://x.test");
  });
});

describe("paypal/capture-order@1", () => {
  test("captures an approved order, keyed by the step, and answers the capture in minor units", async () => {
    const o = await createOrder({ amountCents: 4990, currency: "USD" }, ctx({ stepKey: "run_1:order" }));
    fake.approve(o.id);
    const out = await captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:capture" }));
    expect(out).toEqual({ orderId: o.id, status: "COMPLETED", captureId: "CAP0000000000003", captureStatus: "COMPLETED", amountCents: 4990, currency: "USD" });
    fitsContract(out, captureContract);
    const r = fake.requestsTo("/v2/checkout/orders/*/capture")[0]!;
    expect(r.headers.get("paypal-request-id")).toBe("run_1:capture");
    expect(r.headers.get("prefer")).toBe("return=representation");
  });

  test("a retried capture whose answer was lost never captures twice", async () => {
    const o = await createOrder({ amountCents: 4990, currency: "USD" }, ctx({ stepKey: "run_1:order" }));
    fake.approve(o.id);
    fake.loseNextAnswer();
    expect((await failure(captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:capture" })), captureContract)).code).toBe("upstream_unavailable");
    expect(fake.captures.size).toBe(1);
    const again = await captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:capture", attempt: 2, stepStarts: 2 }));
    expect(again.captureId).toBe([...fake.captures.keys()][0]!);
    expect(fake.captures.size).toBe(1);
  });

  test("an order the buyer has not approved: conflict", async () => {
    const o = await createOrder({ amountCents: 100, currency: "USD" }, ctx({ stepKey: "run_1:order" }));
    const e = await failure(captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:capture" })), captureContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("ORDER_NOT_APPROVED");
  });

  test("an order already captured (another step key): conflict", async () => {
    const o = await createOrder({ amountCents: 100, currency: "USD" }, ctx({ stepKey: "run_1:order" }));
    fake.approve(o.id);
    await captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:capture" }));
    const e = await failure(captureOrder({ orderId: o.id }, ctx({ stepKey: "run_2:capture" })), captureContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("ORDER_ALREADY_CAPTURED");
  });

  test("a declined instrument: provider_rejected", async () => {
    const o = await createOrder({ amountCents: 100, currency: "USD" }, ctx({ stepKey: "run_1:order" }));
    fake.approve(o.id);
    fake.declineNextCapture();
    const e = await failure(captureOrder({ orderId: o.id }, ctx({ stepKey: "run_1:capture" })), captureContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("INSTRUMENT_DECLINED");
  });

  test("a 201 whose capture is DECLINED: provider_rejected, never a success", async () => {
    fake.script({
      path: "/v2/checkout/orders/*/capture",
      status: 201,
      body: { id: "O1", status: "COMPLETED", purchase_units: [{ payments: { captures: [{ id: "C1", status: "DECLINED", amount: { currency_code: "USD", value: "1.00" } }] } }] },
    });
    expect((await failure(captureOrder({ orderId: "O1" }, ctx()), captureContract)).code).toBe("provider_rejected");
  });

  test("a PENDING capture is answered as PENDING", async () => {
    fake.script({
      path: "/v2/checkout/orders/*/capture",
      status: 201,
      body: { id: "O1", status: "COMPLETED", purchase_units: [{ payments: { captures: [{ id: "C1", status: "PENDING", amount: { currency_code: "USD", value: "1.00" } }] } }] },
    });
    expect(await captureOrder({ orderId: "O1" }, ctx())).toEqual({ orderId: "O1", status: "COMPLETED", captureId: "C1", captureStatus: "PENDING", amountCents: 100, currency: "USD" });
  });

  test("a 2xx without a capture: upstream_unavailable (retry reads the same answer)", async () => {
    fake.script({ path: "/v2/checkout/orders/*/capture", status: 201, body: { id: "O1", status: "COMPLETED" } });
    expect((await failure(captureOrder({ orderId: "O1" }, ctx()), captureContract)).code).toBe("upstream_unavailable");
  });

  test("an unknown order: not_found", async () => {
    const e = await failure(captureOrder({ orderId: "NOPE1" }, ctx()), captureContract);
    expect(e.code).toBe("not_found");
  });
});

describe("paypal/refund@1", () => {
  test("refunds part of a capture with the exact decimal amount, keyed by the step", async () => {
    const c = await captured(5000);
    const out = await refund({ id: c.captureId, amountCents: 1550, currency: "usd", noteToPayer: "Sorry", invoiceId: "inv_r1" }, ctx({ stepKey: "run_2:refund" }));
    expect(out).toMatchObject({ status: "COMPLETED", provider: "paypal", captureId: c.captureId, amountCents: 1550, currency: "USD" });
    expect(out.id).toStartWith("REF");
    fitsContract(out, refundContract);
    const [r] = api();
    expect(r).toMatchObject({ method: "POST", path: `/v2/payments/captures/${c.captureId}/refund` });
    expect(r!.headers.get("paypal-request-id")).toBe("run_2:refund");
    expect(r!.body).toEqual({ amount: { value: "15.50", currency_code: "USD" }, note_to_payer: "Sorry", invoice_id: "inv_r1" });
  });

  test("without amountCents it refunds all that is left, with an empty body", async () => {
    const c = await captured(5000);
    const out = await refund({ id: c.captureId }, ctx({ stepKey: "run_2:refund" }));
    expect(out).toMatchObject({ amountCents: 5000, currency: "USD", status: "COMPLETED" });
    expect(api()[0]!.body).toEqual({});
  });

  test("a retried refund never refunds twice", async () => {
    const c = await captured(5000);
    fake.loseNextAnswer();
    expect((await failure(refund({ id: c.captureId, amountCents: 1000, currency: "USD" }, ctx({ stepKey: "run_2:refund" })), refundContract)).code).toBe("upstream_unavailable");
    const again = await refund({ id: c.captureId, amountCents: 1000, currency: "USD" }, ctx({ stepKey: "run_2:refund", stepStarts: 2 }));
    expect(fake.refunds.size).toBe(1);
    expect(again.id).toBe([...fake.refunds.keys()][0]!);
    expect(fake.captures.get(c.captureId)!.refunded).toBe(1000);
  });

  test("amountCents without currency: invalid_input, nothing sent", async () => {
    const e = await failure(refund({ id: "CAP1", amountCents: 100 }, ctx()), refundContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("more than is left: provider_rejected, with PayPal's issue", async () => {
    const c = await captured(5000);
    const e = await failure(refund({ id: c.captureId, amountCents: 9000, currency: "USD" }, ctx()), refundContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("REFUND_AMOUNT_EXCEEDED");
  });

  test("a capture already refunded in full: conflict", async () => {
    const c = await captured(5000);
    await refund({ id: c.captureId }, ctx({ stepKey: "run_2:a" }));
    const e = await failure(refund({ id: c.captureId }, ctx({ stepKey: "run_2:b" })), refundContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("CAPTURE_FULLY_REFUNDED");
  });

  test("an unknown capture: not_found", async () => {
    expect((await failure(refund({ id: "CAPNOPE" }, ctx()), refundContract)).code).toBe("not_found");
  });
});

describe("errors", () => {
  const create = (c = ctx()) => createOrder({ amountCents: 1000, currency: "USD" }, c);

  const scripted: [number, unknown, string][] = [
    [400, { name: "INVALID_REQUEST", message: "Request is not well-formed", details: [{ issue: "INVALID_PARAMETER_VALUE", description: "bad" }] }, "invalid_input"],
    [401, { error: "invalid_token", error_description: "Token signature verification failed" }, "unauthorized"],
    [403, { name: "NOT_AUTHORIZED", message: "Authorization failed due to insufficient permissions.", details: [{ issue: "PERMISSION_DENIED" }] }, "forbidden"],
    [409, { name: "RESOURCE_CONFLICT", message: "conflict" }, "conflict"],
    [422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "PAYEE_ACCOUNT_RESTRICTED", description: "restricted" }] }, "provider_rejected"],
    [422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "DUPLICATE_INVOICE_ID", description: "Duplicate Invoice ID detected." }] }, "conflict"],
    [429, { name: "RATE_LIMIT_REACHED", message: "Too many requests." }, "rate_limited"],
    [500, { name: "INTERNAL_SERVER_ERROR", message: "An internal server error occurred." }, "upstream_unavailable"],
    [503, { name: "SERVICE_UNAVAILABLE" }, "upstream_unavailable"],
  ];
  for (const [status, body, code] of scripted)
    test(`HTTP ${status} ${JSON.stringify(body).slice(0, 60)}: ${code}`, async () => {
      fake.script({ path: "/v2/checkout/orders", status, body, times: 2 });
      const e = await failure(create(), orderContract);
      expect(e.code).toBe(code);
    });

  test("a 401 after a fresh token is not retried again: unauthorized", async () => {
    fake.script({ path: "/v2/checkout/orders", status: 401, body: { error: "invalid_token" }, times: 5 });
    expect((await failure(create(), orderContract)).code).toBe("unauthorized");
    expect(api()).toHaveLength(1); // the token was fresh: no second try
  });

  test("an unreadable 2xx: upstream_unavailable", async () => {
    fake.script({ path: "/v2/checkout/orders", status: 201 });
    expect((await failure(create(), orderContract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v2/checkout/orders", drop: true });
    expect((await failure(create(), orderContract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const e = await failure(create(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), orderContract);
    expect(e.code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout, retryable because PayPal-Request-Id makes the retry safe", async () => {
    const { Server } = await import("node:net").then((m) => ({ Server: m.Server }));
    const silent = new Server((s) => void s); // accepts and never answers
    await new Promise<void>((r) => silent.listen(0, "127.0.0.1", r));
    const port = (silent.address() as any).port;
    try {
      const e = await failure(create(ctx({ connections: conn({ apiBase: `http://127.0.0.1:${port}`, timeoutMs: 200 }) })), orderContract);
      expect(e.code).toBe("timeout");
      expect(orderContract.retryable).toContain("timeout");
    } finally {
      silent.close();
    }
  });
});

describe("paypal/verify-webhook@1", () => {
  const event = { id: "WH-EVT-1", event_type: "PAYMENT.CAPTURE.COMPLETED", create_time: "2026-12-20T12:00:00Z", resource: { id: "CAP1", status: "COMPLETED" } };
  const payload = JSON.stringify(event);
  // The request's headers as a route hands them over; `over` uses the camelCase names, null drops one.
  const headers = (over: Record<string, unknown> = {}) => {
    const transmissionTime = new Date().toISOString();
    const v: Record<string, unknown> = {
      transmissionId: "tx-1",
      transmissionTime,
      transmissionSig: fakeTransmissionSig("tx-1", transmissionTime, FAKE_WEBHOOK_ID, event),
      certUrl: "https://api.paypal.com/v1/notifications/certs/CERT-1",
      authAlgo: "SHA256withRSA",
      ...over,
    };
    const names: Record<string, string> = {
      transmissionId: "paypal-transmission-id",
      transmissionTime: "paypal-transmission-time",
      transmissionSig: "paypal-transmission-sig",
      certUrl: "paypal-cert-url",
      authAlgo: "paypal-auth-algo",
    };
    const h: Record<string, unknown> = { "content-type": "application/json" };
    for (const [k, name] of Object.entries(names)) if (v[k] !== null) h[name] = v[k];
    return { headers: h };
  };

  test("a genuine event: PayPal says SUCCESS, answered with its id, type and resource", async () => {
    const out = await verifyWebhook({ rawBody: payload, ...headers() }, ctx());
    expect(out).toEqual({ valid: true, event, eventId: "WH-EVT-1", type: "PAYMENT.CAPTURE.COMPLETED", resourceId: "CAP1", createdAt: "2026-12-20T12:00:00Z" });
    fitsContract(out, webhookContract);
    const [r] = api();
    expect(r).toMatchObject({ method: "POST", path: "/v1/notifications/verify-webhook-signature" });
    expect(r!.body).toMatchObject({ auth_algo: "SHA256withRSA", cert_url: "https://api.paypal.com/v1/notifications/certs/CERT-1", transmission_id: "tx-1", webhook_id: FAKE_WEBHOOK_ID, webhook_event: event });
  });

  test("the event is sent byte for byte as it arrived, not re-serialized", async () => {
    let raw = "";
    const { startFakeHttp } = await import("../../../../kit/fake-http");
    const tokenOnly = startFakeHttp(async (req) => {
      if (req.path === "/v1/oauth2/token") return Response.json({ access_token: "t", token_type: "Bearer", expires_in: 3600 });
      return Response.json({ verification_status: "SUCCESS" });
    });
    const spaced = `{ "id" : "WH-2",  "event_type":"X", "resource": {"id":"R", "amount": 1.10} }`;
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url).endsWith("verify-webhook-signature")) raw = String(init.body);
      return orig(url, init);
    }) as typeof fetch;
    try {
      await verifyWebhook({ rawBody: spaced, ...headers() }, ctx({ connections: conn({ apiBase: tokenOnly.url }) }));
    } finally {
      globalThis.fetch = orig;
      tokenOnly.stop();
    }
    expect(raw.endsWith(`"webhook_event":${spaced}}`)).toBe(true);
    expect(JSON.parse(raw).webhook_event).toEqual(JSON.parse(spaced));
  });

  test("another event under the same headers: PayPal says FAILURE, invalid_signature", async () => {
    const e = await failure(verifyWebhook({ rawBody: JSON.stringify({ ...event, id: "WH-EVT-2" }), ...headers() }, ctx()), webhookContract);
    expect(e.code).toBe("invalid_signature");
  });

  test("another webhook id in the connection: PayPal says FAILURE, invalid_signature", async () => {
    const e = await failure(verifyWebhook({ rawBody: payload, ...headers() }, ctx({ connections: conn({ webhookId: "WH-OTHER" }) })), webhookContract);
    expect(e.code).toBe("invalid_signature");
  });

  for (const k of ["transmissionId", "transmissionTime", "transmissionSig", "certUrl", "authAlgo"])
    test(`no ${k}: invalid_signature, PayPal not asked`, async () => {
      const e = await failure(verifyWebhook({ rawBody: payload, ...headers({ [k]: null }) } as any, ctx()), webhookContract);
      expect(e.code).toBe("invalid_signature");
      expect(fake.requests).toHaveLength(0);
    });

  test("a transmission time outside the tolerance: invalid_signature, PayPal not asked", async () => {
    for (const shift of [-301_000, 301_000]) {
      const t = new Date(Date.now() + shift).toISOString();
      const e = await failure(verifyWebhook({ rawBody: payload, ...headers({ transmissionTime: t, transmissionSig: fakeTransmissionSig("tx-1", t, FAKE_WEBHOOK_ID, event) }) }, ctx()), webhookContract);
      expect(e.code).toBe("invalid_signature");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("toleranceSeconds widens the window", async () => {
    const t = new Date(Date.now() - 600_000).toISOString();
    const out = await verifyWebhook({ rawBody: payload, ...headers({ transmissionTime: t, transmissionSig: fakeTransmissionSig("tx-1", t, FAKE_WEBHOOK_ID, event) }), toleranceSeconds: 900 }, ctx());
    expect(out.valid).toBe(true);
  });

  test("a transmission time that is no date: invalid_signature", async () => {
    expect((await failure(verifyWebhook({ rawBody: payload, ...headers({ transmissionTime: "yesterday" }) }, ctx()), webhookContract)).code).toBe("invalid_signature");
  });

  test("a payload that is not a JSON object: invalid_input, PayPal not asked", async () => {
    for (const p of ["not json", "[1,2]", "null"]) expect((await failure(verifyWebhook({ rawBody: p, ...headers() }, ctx()), webhookContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("headers in any case and a header given as a list are read", async () => {
    const { headers: h } = headers();
    const mixed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(h)) mixed[k.toUpperCase()] = k === "paypal-auth-algo" ? [v] : v;
    const out = await verifyWebhook({ rawBody: payload, headers: mixed }, ctx());
    expect(out.valid).toBe(true);
  });

  test("no webhookId in the connection: unauthorized", async () => {
    expect((await failure(verifyWebhook({ rawBody: payload, ...headers() }, ctx({ connections: conn({ webhookId: undefined }) })), webhookContract)).code).toBe("unauthorized");
  });

  test("PayPal busy or down: rate_limited / upstream_unavailable, both retryable", async () => {
    fake.script({ path: "/v1/notifications/verify-webhook-signature", status: 429, body: { name: "RATE_LIMIT_REACHED" } });
    expect((await failure(verifyWebhook({ rawBody: payload, ...headers() }, ctx()), webhookContract)).code).toBe("rate_limited");
    fake.script({ path: "/v1/notifications/verify-webhook-signature", status: 500, body: { name: "INTERNAL_SERVER_ERROR" } });
    expect((await failure(verifyWebhook({ rawBody: payload, ...headers() }, ctx()), webhookContract)).code).toBe("upstream_unavailable");
    expect(webhookContract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  });

  test("a 404 from the verify endpoint (an unknown webhook id): invalid_input, a code it declares", async () => {
    fake.script({ path: "/v1/notifications/verify-webhook-signature", status: 404, body: { name: "INVALID_RESOURCE_ID", message: "Webhook ID not found" } });
    expect((await failure(verifyWebhook({ rawBody: payload, ...headers() }, ctx()), webhookContract)).code).toBe("invalid_input");
  });
});

describe("paypal/refund@2", () => {
  async function paidOne() {
    return { id: (await captured(5000)).captureId! };
  }

  test("no amount and no full, as a misspelled template leaves it: refused, nothing sent", async () => {
    const one = await paidOne();
    fake.requests.length = 0;
    for (const amount of [{}, { amountCents: 1050, currency: "USD", full: true }, { full: false }, { amountCents: null, full: true }, { amountCents: "" }, { amountCents: 0 }])
      expect((await failure(refundV2({ ...one, ...amount } as any, ctx()), wholeContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("full: true refunds all that is left", async () => {
    const out = await refundV2({ ...(await paidOne()), full: true }, ctx({ stepKey: "run_9:refund" }));
    expect(out).toMatchObject({ amountCents: 5000, status: "COMPLETED" });
    fitsContract(out, wholeContract);
  });

  test("amountCents refunds that much", async () => {
    expect(await refundV2({ ...(await paidOne()), amountCents: 1050, currency: "USD" }, ctx({ stepKey: "run_9:refund" }))).toMatchObject({ amountCents: 1050 });
  });

  test("amountCents without a currency: a part, in the capture's own", async () => {
    const id = (await captured(5000, "BRL")).captureId!;
    const out = await refundV2({ id, amountCents: 1050 }, ctx({ stepKey: "run_9:refund" }));
    expect(out).toMatchObject({ amountCents: 1050, currency: "BRL" });
    fitsContract(out, wholeContract);
    expect(api().map((r) => r.method)).toEqual(["GET", "POST"]);
    expect(api()[1]!.body).toEqual({ amount: { value: "10.50", currency_code: "BRL" } });
    expect(fake.captures.get(id)!.refunded).toBe(1050);
  });

  test("amountCents without a currency, of a capture PayPal does not know: not_found, nothing refunded", async () => {
    expect((await failure(refundV2({ id: "CAPNOPE", amountCents: 1050 }, ctx()), wholeContract)).code).toBe("not_found");
    expect(fake.refunds.size).toBe(0);
  });
});
