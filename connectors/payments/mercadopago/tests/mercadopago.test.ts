// The mercadopago nodes against the fake Mercado Pago API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { FAKE_TOKEN, REJECT_TOKEN, startFakeMercadoPago } from "../fake/server";
import createPayment from "../nodes/v1/mercadopago/create-payment/create-payment";
import createPaymentContract from "../nodes/v1/mercadopago/create-payment/create-payment.contract.json";
import createPreference from "../nodes/v1/mercadopago/create-preference/create-preference";
import preferenceContract from "../nodes/v1/mercadopago/create-preference/create-preference.contract.json";
import getPayment from "../nodes/v1/mercadopago/get-payment/get-payment";
import getContract from "../nodes/v1/mercadopago/get-payment/get-payment.contract.json";
import { toAmount, toCents } from "../nodes/v1/mercadopago/lib/client";
import refund from "../nodes/v1/mercadopago/refund/refund";
import wholeContract from "../nodes/v2/mercadopago/refund/refund.contract.json";
import refundV2 from "../nodes/v2/mercadopago/refund/refund";
import refundContract from "../nodes/v1/mercadopago/refund/refund.contract.json";
import verifyWebhook, { manifest } from "../nodes/v1/mercadopago/verify-webhook/verify-webhook";
import verifyContract from "../nodes/v1/mercadopago/verify-webhook/verify-webhook.contract.json";

const fake = startFakeMercadoPago();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:pay",
  attempt: 1,
  stepStarts: 1,
  connections: { mercadopago: { accessToken: FAKE_TOKEN, apiBase: fake.url, webhookSecret: "whsec" } },
  ...over,
});
const conn = (c: Record<string, unknown>) => ({ connections: { mercadopago: { accessToken: FAKE_TOKEN, apiBase: fake.url, ...c } } });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

const pix = { amountCents: 1999, method: "pix" as const, customer: { email: "ana@example.com" } };
const card = { amountCents: 5000, method: "card" as const, customer: { email: "ana@example.com" }, cardToken: "tok_ok", paymentMethodId: "visa", installments: 3, issuerId: "25" };
const boleto = {
  amountCents: 10,
  method: "boleto" as const,
  dueDate: "2026-12-30",
  customer: { email: "ana@example.com", firstName: "Ana", lastName: "Souza", document: { type: "CPF" as const, number: "123.456.789-09" } },
};

describe("amounts", () => {
  test("cents become the exact decimal, and back", () => {
    expect(toAmount(1999)).toBe(19.99);
    expect(toAmount(10)).toBe(0.1);
    expect(toAmount(1)).toBe(0.01);
    expect(toAmount(100)).toBe(1);
    expect(toAmount(123456789)).toBe(1234567.89);
    expect(JSON.stringify({ a: toAmount(1999), b: toAmount(10), c: toAmount(29) })).toBe('{"a":19.99,"b":0.1,"c":0.29}');
    for (const c of [1, 7, 10, 29, 99, 101, 1005, 1999, 4990, 99999, 123456789]) expect(toCents(toAmount(c))).toBe(c);
  });

  test("a fraction or a non-positive amount is invalid_input before any request", async () => {
    for (const amountCents of [0, -5, 19.5]) expect((await failure(createPayment({ ...pix, amountCents }, ctx()), createPaymentContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("create-payment", () => {
  test("pix: sends 19.99, the step key, and answers the copia e cola code", async () => {
    const out: any = await createPayment({ ...pix, externalReference: "order-1", notificationUrl: "https://shop.example/mp" }, ctx());
    fitsContract(out, createPaymentContract);
    expect(out).toMatchObject({ status: "pending", provider: "mercadopago", providerStatusDetail: "pending_waiting_transfer", amountCents: 1999, externalReference: "order-1" });
    expect(out.pix.copyPaste).toStartWith("00020126pix-");
    expect(out.pix.qrCode).toStartWith("iVBOR");
    expect(out.pix.expiresAt).toBeString();
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r.headers.get("x-idempotency-key")).toBe("run_1:pay");
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(r.body).toMatchObject({ transaction_amount: 19.99, payment_method_id: "pix", payer: { email: "ana@example.com" }, external_reference: "order-1", notification_url: "https://shop.example/mp" });
  });

  test("boleto: 10 cents go as 0.1, the due date ends that day in Brasília, and it answers the line and page", async () => {
    const out: any = await createPayment(boleto, ctx());
    fitsContract(out, createPaymentContract);
    expect(out.amountCents).toBe(10);
    expect(out.boleto.line).toStartWith("23790.");
    expect(out.boleto.url).toStartWith("https://");
    expect(fake.requests[0]!.body).toMatchObject({
      transaction_amount: 0.1,
      payment_method_id: "bolbradesco",
      date_of_expiration: "2026-12-30T23:59:59.000-03:00",
      payer: { first_name: "Ana", last_name: "Souza", identification: { type: "CPF", number: "12345678909" } },
    });
  });

  test("card: token, installments, brand and issuer go through; approved", async () => {
    const out: any = await createPayment(card, ctx());
    expect(out).toMatchObject({ status: "approved", providerStatusDetail: "accredited", amountCents: 5000 });
    expect(out.pix).toBeUndefined();
    expect(fake.requests[0]!.body).toMatchObject({ token: "tok_ok", installments: 3, payment_method_id: "visa", issuer_id: "25", transaction_amount: 50 });
  });

  test("a declined card is not an error: status rejected with Mercado Pago's detail", async () => {
    const out: any = await createPayment({ ...card, cardToken: REJECT_TOKEN }, ctx());
    expect(out).toMatchObject({ status: "rejected", providerStatusDetail: "cc_rejected_insufficient_amount" });
  });

  test("the same step key answers the same payment: one charge", async () => {
    const a: any = await createPayment(card, ctx());
    const b: any = await createPayment(card, ctx({ attempt: 2, stepStarts: 2 }));
    expect(b.id).toBe(a.id);
    expect(fake.payments.size).toBeGreaterThan(0);
    expect([...fake.payments.values()].filter((p) => p.id === Number(a.id))).toHaveLength(1);
    const c: any = await createPayment(card, ctx({ stepKey: "run_2:pay" }));
    expect(c.id).not.toBe(a.id);
  });

  test("the answer lost after the charge: timeout, and the retry with the same key answers that payment, no second charge", async () => {
    fake.loseNext();
    const e = await failure(createPayment(card, ctx({ stepKey: "run_lost:pay" })), createPaymentContract);
    expect(e.code).toBe("timeout");
    expect(createPaymentContract.retryable).toContain("timeout");
    expect(fake.payments.size).toBe(1); // Mercado Pago charged; the answer never came back
    const [charged] = [...fake.payments.values()];
    const retry: any = await createPayment(card, ctx({ stepKey: "run_lost:pay", attempt: 2, stepStarts: 2 }));
    expect(retry.id).toBe(String(charged.id));
    expect(fake.payments.size).toBe(1);
  });

  test("a dropped connection before Mercado Pago acted: timeout too (the node cannot tell), and the retry charges once", async () => {
    fake.script({ method: "POST", path: "/v1/payments", drop: true });
    expect((await failure(createPayment(card, ctx({ stepKey: "run_drop:pay" })), createPaymentContract)).code).toBe("timeout");
    await createPayment(card, ctx({ stepKey: "run_drop:pay", stepStarts: 2 }));
    await createPayment(card, ctx({ stepKey: "run_drop:pay", stepStarts: 3 }));
    expect(fake.payments.size).toBe(1);
  });

  test("outside a run (no step key) it makes up a key", async () => {
    await createPayment(pix, ctx({ stepKey: null, stepStarts: null }));
    expect(fake.requests[0]!.headers.get("x-idempotency-key")).toMatch(/^blok-[0-9a-f-]{36}$/);
  });

  test("a card without cardToken, a foreign currency or a bad due date: invalid_input, nothing sent", async () => {
    for (const bad of [{ ...card, cardToken: undefined }, { ...pix, currency: "USD" }, { ...pix, dueDate: "tomorrow" }, { ...card, dueDate: "2026-12-30" }])
      expect((await failure(createPayment(bad as any, ctx()), createPaymentContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("no accessToken: a configuration error, nothing sent", async () => {
    const e: any = await createPayment(pix, ctx({ connections: { mercadopago: { apiBase: fake.url } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors", () => {
  const cases: [number, string][] = [
    [400, "invalid_input"],
    [403, "forbidden"],
    [409, "conflict"],
    [429, "rate_limited"],
    [500, "upstream_unavailable"],
    [503, "upstream_unavailable"],
  ];
  for (const [status, code] of cases)
    test(`${status}: ${code}, in Mercado Pago's words`, async () => {
      fake.script({ method: "POST", path: "/v1/payments", status, body: { message: `said ${status}`, error: "x", status, cause: [{ code: 1, description: "why" }] } });
      const e = await failure(createPayment(pix, ctx()), createPaymentContract);
      expect(e.code).toBe(code);
      expect(e.message).toContain(`said ${status}`);
      expect(e.message).toContain("why");
    });

  test("400 from the service itself: invalid_input with its cause", async () => {
    const e = await failure(createPayment({ ...pix, customer: { email: "" } } as any, ctx()), createPaymentContract);
    expect(e.code).toBe("invalid_input");
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(createPayment(pix, conn({ accessToken: "TEST-wrong-secret-token" })), createPaymentContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-secret");
  });

  test("the same key with another body: conflict", async () => {
    await createPayment(pix, ctx());
    expect((await failure(createPayment({ ...pix, amountCents: 2000 }, ctx()), createPaymentContract)).code).toBe("conflict");
  });

  test("nothing listening: upstream_unavailable (nothing was sent)", async () => {
    const e = await failure(createPayment(pix, conn({ apiBase: "http://127.0.0.1:9" })), createPaymentContract);
    expect(e.code).toBe("upstream_unavailable");
  });

  test("a 2xx without a readable body on a write: timeout (it may have acted)", async () => {
    fake.script({ method: "POST", path: "/v1/payments", status: 201 });
    expect((await failure(createPayment(pix, ctx()), createPaymentContract)).code).toBe("timeout");
  });
});

describe("get-payment", () => {
  test("reads a payment as create-payment answered it", async () => {
    const made: any = await createPayment(boleto, ctx());
    const out: any = await getPayment({ id: made.id }, ctx());
    fitsContract(out, getContract);
    expect(out).toEqual(made);
  });

  test("an unknown id: not_found; a non-numeric id: invalid_input without a request", async () => {
    expect((await failure(getPayment({ id: "999" }, ctx()), getContract)).code).toBe("not_found");
    fake.reset();
    expect((await failure(getPayment({ id: "../x" }, ctx()), getContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("429 and 5xx on a read: rate_limited and upstream_unavailable", async () => {
    fake.script({ method: "GET", path: "/v1/payments/*", status: 429, body: { message: "too many" } });
    expect((await failure(getPayment({ id: "1" }, ctx()), getContract)).code).toBe("rate_limited");
    fake.script({ method: "GET", path: "/v1/payments/*", status: 502, body: { message: "bad gateway" } });
    expect((await failure(getPayment({ id: "1" }, ctx()), getContract)).code).toBe("upstream_unavailable");
  });
});

describe("refund", () => {
  test("a partial refund sends the decimal amount and the step key; a second with the same key refunds nothing more", async () => {
    const paid: any = await createPayment(card, ctx({ stepKey: "run_r:pay" }));
    const r: any = await refund({ id: paid.id, amountCents: 1999 }, ctx({ stepKey: "run_r:refund" }));
    fitsContract(r, refundContract);
    expect(r).toMatchObject({ status: "approved", provider: "mercadopago", paymentId: paid.id, amountCents: 1999 });
    const req = fake.requestsTo("/v1/payments/*/refunds", "POST")[0]!;
    expect(req.body).toEqual({ amount: 19.99 });
    expect(req.headers.get("x-idempotency-key")).toBe("run_r:refund");
    const again: any = await refund({ id: paid.id, amountCents: 1999 }, ctx({ stepKey: "run_r:refund", stepStarts: 2 }));
    expect(again.id).toBe(r.id);
    expect((await getPayment({ id: paid.id }, ctx())) as any).toMatchObject({ refundedCents: 1999, status: "approved" });
  });

  test("no amount refunds everything left", async () => {
    const paid: any = await createPayment(card, ctx({ stepKey: "run_f:pay" }));
    const r: any = await refund({ id: paid.id }, ctx({ stepKey: "run_f:refund" }));
    expect(r.amountCents).toBe(5000);
    expect(fake.requestsTo("/v1/payments/*/refunds", "POST")[0]!.body).toEqual({});
    expect((await getPayment({ id: paid.id }, ctx())) as any).toMatchObject({ status: "refunded", refundedCents: 5000 });
  });

  test("an unknown payment: not_found; more than was paid: invalid_input", async () => {
    expect((await failure(refund({ id: "42" }, ctx({ stepKey: "run_x:refund" })), refundContract)).code).toBe("not_found");
    const paid: any = await createPayment(card, ctx({ stepKey: "run_y:pay" }));
    expect((await failure(refund({ id: paid.id, amountCents: 999999 }, ctx({ stepKey: "run_y:refund" })), refundContract)).code).toBe("invalid_input");
  });

  test("a refund whose answer is lost: timeout; the retry with the same key answers that refund, refunded once", async () => {
    const paid: any = await createPayment(card, ctx({ stepKey: "run_l:pay" }));
    fake.loseNext();
    expect((await failure(refund({ id: paid.id, amountCents: 1000 }, ctx({ stepKey: "run_l:refund" })), refundContract)).code).toBe("timeout");
    const r: any = await refund({ id: paid.id, amountCents: 1000 }, ctx({ stepKey: "run_l:refund", stepStarts: 2 }));
    expect(r.amountCents).toBe(1000);
    expect((await getPayment({ id: paid.id }, ctx())) as any).toMatchObject({ refundedCents: 1000 });
  });
});

describe("create-preference", () => {
  test("items in cents become unit_price decimals; answers initPoint", async () => {
    const out: any = await createPreference(
      {
        items: [{ title: "Camiseta", quantity: 2, unitPriceCents: 4990 }],
        payer: { email: "ana@example.com", firstName: "Ana" },
        backUrls: { success: "https://shop.example/ok", failure: "https://shop.example/fail" },
        autoReturn: "approved",
        notificationUrl: "https://shop.example/mp",
        externalReference: "order-9",
      },
      ctx({ stepKey: "run_p:pref" }),
    );
    fitsContract(out, preferenceContract);
    expect(out.initPoint).toContain(out.id);
    expect(out.sandboxInitPoint).toContain("sandbox");
    expect(out.externalReference).toBe("order-9");
    const r = fake.requests[0]!;
    expect(r.headers.get("x-idempotency-key")).toBe("run_p:pref");
    expect(r.body).toMatchObject({
      items: [{ title: "Camiseta", quantity: 2, unit_price: 49.9, currency_id: "BRL" }],
      payer: { email: "ana@example.com", name: "Ana" },
      back_urls: { success: "https://shop.example/ok" },
      auto_return: "approved",
      notification_url: "https://shop.example/mp",
      external_reference: "order-9",
    });
  });

  test("autoReturn without a success URL, or no items: invalid_input, nothing sent", async () => {
    for (const bad of [{ items: [{ title: "x", quantity: 1, unitPriceCents: 1 }], autoReturn: "all" }, { items: [] }])
      expect((await failure(createPreference(bad as any, ctx()), preferenceContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("429: rate_limited", async () => {
    fake.script({ method: "POST", path: "/checkout/preferences", status: 429, body: { message: "too many" } });
    expect((await failure(createPreference({ items: [{ title: "x", quantity: 1, unitPriceCents: 1 }] }, ctx()), preferenceContract)).code).toBe("rate_limited");
  });
});

describe("verify-webhook", () => {
  const sign = (dataId: string | null, requestId: string | null, ts: string, secret = "whsec") =>
    createHmac("sha256", secret).update(manifest(dataId, requestId, ts)).digest("hex");
  const body = JSON.stringify({ action: "payment.updated", type: "payment", data: { id: "123456" } });
  const now = () => String(Math.floor(Date.now() / 1000));

  test("the manifest is Mercado Pago's template", () => {
    expect(manifest("123456", "req-1", "1704908010")).toBe("id:123456;request-id:req-1;ts:1704908010;");
    expect(manifest("ABC123", null, "1")).toBe("id:abc123;ts:1;");
  });

  test("valid: data.id from the query string, headers in any case; answers the event", async () => {
    const ts = now();
    const out: any = await verifyWebhook(
      { headers: { "X-Signature": `ts=${ts},v1=${sign("123456", "req-1", ts)}`, "X-Request-Id": "req-1" }, rawBody: body, query: { "data.id": "123456", type: "payment" }, maxAgeSeconds: 300 },
      ctx(),
    );
    fitsContract(out, verifyContract);
    expect(out).toMatchObject({ valid: true, dataId: "123456", type: "payment", action: "payment.updated", requestId: "req-1", ts });
    expect(out.event.data.id).toBe("123456");
  });

  test("valid: data.id from the body when the query has none", async () => {
    const ts = now();
    const out: any = await verifyWebhook({ headers: { "x-signature": `ts=${ts},v1=${sign("123456", "req-2", ts)}`, "x-request-id": "req-2" }, rawBody: body }, ctx());
    expect(out.dataId).toBe("123456");
  });

  test("a body already parsed into an object works too", async () => {
    const ts = now();
    const out: any = await verifyWebhook({ headers: { "x-signature": `ts=${ts},v1=${sign("123456", "req-3", ts)}`, "x-request-id": "req-3" }, rawBody: JSON.parse(body) }, ctx());
    expect(out).toMatchObject({ dataId: "123456", type: "payment" });
  });

  test("a wrong secret, a tampered id, no header, a malformed header: invalid_signature", async () => {
    const ts = now();
    const bad = [
      { "x-signature": `ts=${ts},v1=${sign("123456", "req-1", ts, "other")}`, "x-request-id": "req-1" },
      { "x-signature": `ts=${ts},v1=${sign("999", "req-1", ts)}`, "x-request-id": "req-1" },
      { "x-request-id": "req-1" },
      { "x-signature": "garbage", "x-request-id": "req-1" },
    ];
    for (const headers of bad) expect((await failure(verifyWebhook({ headers, rawBody: body }, ctx()), verifyContract)).code).toBe("invalid_signature");
  });

  test("an old ts past maxAgeSeconds: invalid_signature; without maxAgeSeconds it passes", async () => {
    const ts = String(Math.floor(Date.now() / 1000) - 3600);
    const headers = { "x-signature": `ts=${ts},v1=${sign("123456", "req-1", ts)}`, "x-request-id": "req-1" };
    expect((await failure(verifyWebhook({ headers, rawBody: body, maxAgeSeconds: 300 }, ctx()), verifyContract)).code).toBe("invalid_signature");
    expect(((await verifyWebhook({ headers, rawBody: body }, ctx())) as any).valid).toBe(true);
  });

  test("a ts in milliseconds is read as such for maxAgeSeconds", async () => {
    const ts = String(Date.now());
    const headers = { "x-signature": `ts=${ts},v1=${sign("123456", "req-1", ts)}`, "x-request-id": "req-1" };
    expect(((await verifyWebhook({ headers, rawBody: body, maxAgeSeconds: 300 }, ctx())) as any).valid).toBe(true);
  });

  test("no webhookSecret: a configuration error", async () => {
    const e: any = await verifyWebhook({ headers: {}, rawBody: body }, conn({})).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  });
});

describe("mercadopago/refund@2", () => {
  async function paidOne() {
    const { id }: any = await createPayment(card, ctx({ stepKey: "run_0:pay" }));
    fake.requests.length = 0;
    return { id };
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
    expect(out).toMatchObject({ amountCents: 5000 });
    fitsContract(out, wholeContract);
  });

  test("amountCents refunds that much", async () => {
    expect(await refundV2({ ...(await paidOne()), amountCents: 1050 }, ctx({ stepKey: "run_9:refund" }))).toMatchObject({ amountCents: 1050 });
  });
});
