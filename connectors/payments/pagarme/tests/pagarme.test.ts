// The pagarme nodes against the fake Pagar.me API v5: one test per behaviour their contracts promise.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CARD_DECLINED, CARD_OK, FAKE_KEY, startFakePagarme } from "../fake/server";
import orderContract from "../nodes/v1/pagarme/create-order/create-order.contract.json";
import createOrder, { orderCode } from "../nodes/v1/pagarme/create-order/create-order";
import getContract from "../nodes/v1/pagarme/get-charge/get-charge.contract.json";
import getCharge from "../nodes/v1/pagarme/get-charge/get-charge";
import refundContract from "../nodes/v1/pagarme/refund/refund.contract.json";
import refund from "../nodes/v1/pagarme/refund/refund";
import wholeContract from "../nodes/v2/pagarme/refund/refund.contract.json";
import refundV2 from "../nodes/v2/pagarme/refund/refund";
import hookContract from "../nodes/v1/pagarme/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/pagarme/verify-webhook/verify-webhook";

const fake = startFakePagarme();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const HOOK_USER = "hook_user_fake";
const HOOK_PASS = "hook_password_fake_catalog";
const conn = (over: Record<string, unknown> = {}) => ({ pagarme: { secretKey: FAKE_KEY, apiBase: `${fake.url}/core/v5`, webhookUser: HOOK_USER, webhookPassword: HOOK_PASS, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:pay", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ANA = { name: "Ana Souza", document: "123.456.789-09", email: "ana@example.com", phone: "+55 11 99999-8888" };
const ADDRESS = { line1: "Rua A, 10, Centro", zipCode: "01001-000", city: "São Paulo", state: "SP" };
const pix = (over: Record<string, unknown> = {}) => ({ amountCents: 4990, currency: "BRL" as const, method: "pix" as const, customer: ANA, ...over });
const basic = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;

// The thrown error: a code its contract declares, and never a secret in its message.
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const secret of [FAKE_KEY, btoa(`${FAKE_KEY}:`), HOOK_PASS]) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

// Every key of the output is in the contract (closed), every required one is there, nested objects too.
function fitsContract(out: any, schema: any) {
  if (out === null) return expect(schema.type).toContain("null");
  if (Array.isArray(out)) return out.forEach((x) => fitsContract(x, schema.items));
  if (typeof out !== "object") return;
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required ?? []) expect(out).toHaveProperty(k);
  for (const [k, v] of Object.entries(out)) fitsContract(v, schema.properties[k]);
}

async function paidCard(amountCents = 10000) {
  const out = await createOrder({ ...pix({ amountCents }), method: "card", cardToken: CARD_OK }, ctx({ stepKey: `run_setup:${Math.random()}` }));
  fake.requests.length = 0;
  return out.id;
}

describe("pagarme/create-order@1", () => {
  test("a Pix order: Basic auth, the step key as Idempotency-Key and order code, cents, the QR back", async () => {
    const out = await createOrder(pix({ description: "Pedido 42" }), ctx());
    expect(out).toMatchObject({ id: "ch_fake0000000002", orderId: "or_fake0000000001", code: "run_1:pay", status: "pending", provider: "pagarme", providerStatus: "pending", method: "pix", amountCents: 4990, paidCents: 0, refundedCents: 0, currency: "BRL", boleto: null, card: null });
    expect(out.pix!.copyPaste).toStartWith("000201");
    expect(out.pix!.qrCode).toBe("https://fake.pagar.me/pix/ch_fake0000000002.png");
    expect(out.pix!.expiresAt).toBe("2026-12-17T14:00:00Z");
    fitsContract(out, orderContract.output);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/core/v5/orders" });
    expect(r.headers.get("authorization")).toBe(`Basic ${btoa(`${FAKE_KEY}:`)}`);
    expect(r.headers.get("idempotency-key")).toBe("run_1:pay");
    expect(r.body).toEqual({
      code: "run_1:pay",
      closed: true,
      items: [{ amount: 4990, description: "Pedido 42", quantity: 1, code: "item" }],
      customer: { name: "Ana Souza", email: "ana@example.com", document: "12345678909", document_type: "CPF", type: "individual", phones: { mobile_phone: { country_code: "55", area_code: "11", number: "999998888" } } },
      payments: [{ payment_method: "pix", amount: 4990, pix: { expires_in: 3600 } }],
    });
  });

  test("a boleto order sends the due date and the address, and answers the line and URLs", async () => {
    const out = await createOrder(pix({ method: "boleto", dueDate: "2026-12-30", customer: { ...ANA, document: "12.345.678/0001-95", phone: undefined, address: ADDRESS } }), ctx());
    expect(out).toMatchObject({ method: "boleto", status: "pending", providerStatus: "pending", pix: null, card: null });
    expect(out.boleto).toEqual({ line: "34191090080012345678900123456789812340000001000", url: "https://fake.pagar.me/boleto/ch_fake0000000002", pdf: "https://fake.pagar.me/boleto/ch_fake0000000002/pdf", dueAt: "2026-12-30T23:59:59Z" });
    fitsContract(out, orderContract.output);
    const b = fake.requests[0]!.body;
    expect(b.customer).toMatchObject({ document: "12345678000195", document_type: "CNPJ", type: "company", address: { line_1: "Rua A, 10, Centro", zip_code: "01001000", city: "São Paulo", state: "SP", country: "BR" } });
    expect(b.customer.phones).toBeUndefined();
    expect(b.payments[0]).toEqual({ payment_method: "boleto", amount: 4990, boleto: { due_at: "2026-12-30T23:59:59Z" } });
  });

  test("a card order with a token is captured and paid", async () => {
    const out = await createOrder(pix({ method: "card", cardToken: CARD_OK, installments: 3, statementDescriptor: "LOJA" }), ctx());
    expect(out).toMatchObject({ method: "card", status: "paid", providerStatus: "paid", paidCents: 4990, card: { brand: "Visa", lastFour: "4242", acquirerMessage: "Transação aprovada com sucesso" } });
    fitsContract(out, orderContract.output);
    expect(fake.requests[0]!.body.payments[0]).toEqual({ payment_method: "credit_card", amount: 4990, credit_card: { operation_type: "auth_and_capture", installments: 3, statement_descriptor: "LOJA", card_token: CARD_OK } });
  });

  test("a refused card (HTTP 200, charge failed) is provider_rejected with the acquirer's message", async () => {
    const e = await failure(createOrder(pix({ method: "card", cardToken: CARD_DECLINED }), ctx()), orderContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("Transação não autorizada");
  });

  test.each([
    ["no phone for Pix", pix({ customer: { ...ANA, phone: undefined } })],
    ["no address for boleto", pix({ method: "boleto" })],
    ["no token for card", pix({ method: "card" })],
    ["a token for Pix", pix({ cardToken: CARD_OK })],
    ["a bad document", pix({ customer: { ...ANA, document: "123" } })],
    ["no email", pix({ customer: { ...ANA, email: undefined } })],
    ["a fractional amount", pix({ amountCents: 49.9 })],
    ["a foreign phone", pix({ customer: { ...ANA, phone: "+1 415 555 0100" } })],
    ["another currency", pix({ currency: "USD" })],
  ])("refused locally, nothing sent: %s", async (_, input) => {
    const e = await failure(createOrder(input as any, ctx()), orderContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("Pagar.me's 422 is invalid_input with its field messages", async () => {
    fake.script({ path: "/core/v5/orders", status: 422, body: { message: "The request is invalid.", errors: { "order.customer.name": ["The name field is required."] } } });
    const e = await failure(createOrder(pix(), ctx()), orderContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("order.customer.name: The name field is required.");
  });

  test.each([
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [412, "provider_rejected"],
    [429, "rate_limited"],
    [500, "upstream_unavailable"],
    [503, "upstream_unavailable"],
  ])("HTTP %i is %s", async (status, code) => {
    fake.script({ path: "/core/v5/orders", status, body: { message: "scripted" } });
    expect((await failure(createOrder(pix(), ctx()), orderContract)).code).toBe(code);
  });

  test("a wrong key is unauthorized and the message never carries it", async () => {
    const e = await failure(createOrder(pix(), ctx({ connections: conn({ secretKey: "sk_test_wrong_key_value" }) })), orderContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("sk_test_wrong_key_value");
  });

  test("a connection without secretKey is unauthorized before anything is sent", async () => {
    expect((await failure(createOrder(pix(), ctx({ connections: conn({ secretKey: undefined }) })), orderContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("nothing listening is upstream_unavailable", async () => {
    const e = await failure(createOrder(pix(), ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), orderContract);
    expect(e.code).toBe("upstream_unavailable");
  });

  test("a dropped connection is upstream_unavailable (retryable: the Idempotency-Key makes the retry safe)", async () => {
    fake.script({ path: "/core/v5/orders", drop: true });
    expect((await failure(createOrder(pix(), ctx()), orderContract)).code).toBe("upstream_unavailable");
    expect(orderContract.retryable).toEqual(expect.arrayContaining(["upstream_unavailable", "rate_limited", "timeout"]));
  });

  test("no answer in time is timeout", async () => {
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    const real = AbortSignal.timeout;
    AbortSignal.timeout = () => real(50);
    try {
      const e = await failure(createOrder(pix(), ctx({ connections: conn({ apiBase: `http://127.0.0.1:${slow.port}` }) })), orderContract);
      expect(e.code).toBe("timeout");
    } finally {
      AbortSignal.timeout = real;
      slow.stop(true);
    }
  });

  test("an answer lost after Pagar.me charged: the replay finds the order by code and sends no second one", async () => {
    fake.loseNextAnswer();
    expect((await failure(createOrder(pix({ method: "card", cardToken: CARD_OK }), ctx()), orderContract)).code).toBe("upstream_unavailable");
    expect(fake.orders.size).toBe(1);
    const again = await createOrder(pix({ method: "card", cardToken: CARD_OK }), ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toMatchObject({ id: [...fake.charges.keys()][0], status: "paid", code: "run_1:pay" });
    expect(fake.orders.size).toBe(1);
    expect(fake.requestsTo("/core/v5/orders", "POST")).toHaveLength(1);
    expect(fake.requestsTo("/core/v5/orders", "GET")[0]!.query.get("code")).toBe("run_1:pay");
  });

  test("a replay that finds no order sends it with the same Idempotency-Key, once", async () => {
    fake.script({ path: "/core/v5/orders", method: "POST", status: 502 });
    await failure(createOrder(pix(), ctx()), orderContract);
    const out = await createOrder(pix(), ctx({ attempt: 2, stepStarts: 2 }));
    expect(out.status).toBe("pending");
    expect(fake.orders.size).toBe(1);
    expect(fake.requestsTo("/core/v5/orders", "POST").map((r) => r.headers.get("idempotency-key"))).toEqual(["run_1:pay", "run_1:pay"]);
  });

  test("the same Idempotency-Key twice gets the first answer back (Pagar.me replays it)", async () => {
    const a = await createOrder(pix(), ctx());
    const b = await createOrder(pix(), ctx()); // stepStarts 1 both times: only the key protects it
    expect(b.id).toBe(a.id);
    expect(fake.orders.size).toBe(1);
  });

  test("a replay of a refused card stays provider_rejected and charges nothing again", async () => {
    await failure(createOrder(pix({ method: "card", cardToken: CARD_DECLINED }), ctx()), orderContract);
    const e = await failure(createOrder(pix({ method: "card", cardToken: CARD_DECLINED }), ctx({ stepStarts: 2 })), orderContract);
    expect(e.code).toBe("provider_rejected");
    expect(fake.requestsTo("/core/v5/orders", "POST")).toHaveLength(1);
  });

  test("a step key longer than 52 characters becomes a stable hashed code; your own code wins", async () => {
    const long = `run_${"x".repeat(60)}:steps/pay`;
    expect(orderCode(long)).toHaveLength(52);
    expect(orderCode(long)).toBe(orderCode(long));
    const out = await createOrder(pix(), ctx({ stepKey: long }));
    expect(out.code).toBe(orderCode(long));
    expect(fake.requests[0]!.headers.get("idempotency-key")).toBe(long);
    const mine = await createOrder(pix({ code: "order-42" }), ctx({ stepKey: "run_2:pay" }));
    expect(mine.code).toBe("order-42");
  });

  test("outside a run (no stepKey) it sends no Idempotency-Key and no code", async () => {
    await createOrder(pix(), ctx({ stepKey: null, stepStarts: null }));
    expect(fake.requests[0]!.headers.get("idempotency-key")).toBeNull();
    expect(fake.requests[0]!.body.code).toBeUndefined();
  });
});

describe("pagarme/get-charge@1", () => {
  test("reads a charge after the payer paid it", async () => {
    const { id } = await createOrder(pix(), ctx());
    await fake.pay(id);
    fake.requests.length = 0;
    const out = await getCharge({ id }, ctx());
    expect(out).toMatchObject({ id, status: "paid", provider: "pagarme", providerStatus: "paid", paidCents: 4990, method: "pix" });
    fitsContract(out, getContract.output);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: `/core/v5/charges/${id}` });
  });

  test("an unknown charge is not_found; a malformed id is invalid_input without a request", async () => {
    expect((await failure(getCharge({ id: "ch_nope" }, ctx()), getContract)).code).toBe("not_found");
    fake.requests.length = 0;
    expect((await failure(getCharge({ id: "../orders" }, ctx()), getContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("429 is rate_limited, nothing listening is upstream_unavailable", async () => {
    fake.script({ path: "/core/v5/charges/*", status: 429 });
    expect((await failure(getCharge({ id: "ch_x" }, ctx()), getContract)).code).toBe("rate_limited");
    expect((await failure(getCharge({ id: "ch_x" }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), getContract)).code).toBe("upstream_unavailable");
  });
});

describe("pagarme/refund@1", () => {
  test("a full refund of a paid card: DELETE with the Idempotency-Key and no body", async () => {
    const id = await paidCard();
    const out = await refund({ id }, ctx({ stepKey: "run_1:refund" }));
    expect(out).toMatchObject({ id, status: "refunded", provider: "pagarme", providerStatus: "canceled", refundedCents: 10000, requestedCents: 10000 });
    fitsContract(out, refundContract.output);
    const del = fake.requestsTo(`/core/v5/charges/${id}`, "DELETE");
    expect(del).toHaveLength(1);
    expect(del[0]!.headers.get("idempotency-key")).toBe("run_1:refund");
    expect(del[0]!.body).toBeNull();
  });

  test("a partial refund sends the amount and leaves the charge partially refunded", async () => {
    const id = await paidCard();
    const out = await refund({ id, amountCents: 2500 }, ctx());
    expect(out).toMatchObject({ status: "partially_refunded", providerStatus: "paid", refundedCents: 2500, requestedCents: 2500 });
    expect(fake.requestsTo(`/core/v5/charges/${id}`, "DELETE")[0]!.body).toEqual({ amount: 2500 });
  });

  test("an amount above what is left is invalid_input, and nothing is sent", async () => {
    const id = await paidCard();
    await refund({ id, amountCents: 8000 }, ctx({ stepKey: "run_1:r1" }));
    fake.requests.length = 0;
    expect((await failure(refund({ id, amountCents: 2001 }, ctx({ stepKey: "run_1:r2" })), refundContract)).code).toBe("invalid_input");
    expect(fake.requestsTo(`/core/v5/charges/${id}`, "DELETE")).toHaveLength(0);
  });

  test("an already canceled charge is conflict on a first start", async () => {
    const id = await paidCard();
    await refund({ id }, ctx({ stepKey: "run_1:r1" }));
    expect((await failure(refund({ id }, ctx({ stepKey: "run_2:r1" })), refundContract)).code).toBe("conflict");
  });

  test("a failed charge is conflict", async () => {
    await failure(createOrder(pix({ method: "card", cardToken: CARD_DECLINED }), ctx()), orderContract);
    const id = [...fake.charges.keys()][0]!;
    expect((await failure(refund({ id }, ctx({ stepKey: "run_1:r" })), refundContract)).code).toBe("conflict");
  });

  test("an answer lost after Pagar.me refunded: the replay answers the canceled charge and sends nothing", async () => {
    const id = await paidCard();
    fake.script({ path: `/core/v5/charges/${id}`, method: "GET", status: 200, body: { ...fake.charges.get(id) } }); // the first read
    fake.loseNextAnswer(2); // the scripted GET is answered by the script: the DELETE (and Bun's resend of it) is lost
    expect((await failure(refund({ id }, ctx()), refundContract)).code).toBe("upstream_unavailable");
    expect(fake.charges.get(id)!.canceled_amount).toBe(10000);
    fake.requests.length = 0;
    const again = await refund({ id }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toMatchObject({ id, status: "refunded", refundedCents: 10000 });
    expect(fake.requestsTo(`/core/v5/charges/${id}`, "DELETE")).toHaveLength(0);
  });

  test("a partial refund replayed after a lost answer is refunded once (same Idempotency-Key)", async () => {
    const id = await paidCard();
    fake.script({ path: `/core/v5/charges/${id}`, method: "GET", status: 200, body: { ...fake.charges.get(id) } });
    fake.loseNextAnswer(2);
    await failure(refund({ id, amountCents: 6000 }, ctx()), refundContract);
    const again = await refund({ id, amountCents: 6000 }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toMatchObject({ status: "partially_refunded", refundedCents: 6000 });
    expect(fake.charges.get(id)!.canceled_amount).toBe(6000);
  });

  test("an unknown charge is not_found; a 5xx on the DELETE is upstream_unavailable", async () => {
    expect((await failure(refund({ id: "ch_nope" }, ctx()), refundContract)).code).toBe("not_found");
    const id = await paidCard();
    fake.script({ path: `/core/v5/charges/${id}`, method: "DELETE", status: 500 });
    expect((await failure(refund({ id }, ctx()), refundContract)).code).toBe("upstream_unavailable");
  });

  test("a zero or fractional amount is invalid_input without a request", async () => {
    expect((await failure(refund({ id: "ch_x", amountCents: 0 }, ctx()), refundContract)).code).toBe("invalid_input");
    expect((await failure(refund({ id: "ch_x", amountCents: 1.5 }, ctx()), refundContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("pagarme/verify-webhook@1", () => {
  const auth = (authorization: string | null) => (authorization === null ? {} : { authorization });
  const hook = (type: string, data: object) => JSON.stringify({ id: "hook_fake1", account: { id: "acc_1", name: "Loja" }, type, created_at: "2026-12-17T13:00:00", data });

  test("right credentials, and the charge is read again: its true state, not the payload's", async () => {
    const { id } = await createOrder(pix(), ctx());
    await fake.pay(id);
    fake.requests.length = 0;
    // The payload lies about the amount; the answer comes from Pagar.me.
    const out = await verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: hook("charge.paid", { id, amount: 1, status: "paid" }) }, ctx());
    expect(out).toEqual({ valid: true, confirmed: true, event: { id: "hook_fake1", type: "charge.paid" }, hookId: "hook_fake1", payments: [{ id, orderId: "or_fake0000000001", status: "paid", providerStatus: "paid", method: "pix", amountCents: 4990, paidCents: 4990, refundedCents: 0 }] });
    fitsContract(out, hookContract.output);
    expect(fake.requests.map((r) => `${r.method} ${r.path}`)).toEqual([`GET /core/v5/charges/${id}`]);
  });

  test("the parsed body (${request.body}) serves as well as its text", async () => {
    const { id } = await createOrder(pix(), ctx());
    const out = await verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: JSON.parse(hook("charge.paid", { id })) }, ctx());
    expect(out).toMatchObject({ valid: true, confirmed: true, payments: [{ id, status: "pending" }] });
  });

  test("the Authorization header is found in any case", async () => {
    const { id } = await createOrder(pix(), ctx());
    const out = await verifyWebhook({ headers: { "content-type": "application/json", Authorization: basic(HOOK_USER, HOOK_PASS) }, rawBody: hook("charge.created", { id }) }, ctx());
    expect(out).toMatchObject({ confirmed: true, event: { type: "charge.created" }, payments: [{ id, status: "pending" }] });
  });

  test("an order event reads the order again", async () => {
    const { orderId } = await createOrder(pix(), ctx());
    const out = await verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: hook("order.paid", { id: orderId }) }, ctx());
    expect(out.payments).toHaveLength(1);
    expect(out.payments[0]).toMatchObject({ orderId, status: "pending" });
  });

  test("wrong, missing, repeated or malformed credentials are invalid_signature, before any request", async () => {
    for (const authorization of [basic(HOOK_USER, "wrong"), null, "Bearer x", basic(HOOK_USER, HOOK_PASS).toLowerCase()]) {
      expect((await failure(verifyWebhook({ headers: auth(authorization), rawBody: hook("charge.paid", { id: "ch_1" }) }, ctx()), hookContract)).code).toBe("invalid_signature");
    }
    const twice = { authorization: [basic(HOOK_USER, HOOK_PASS), basic(HOOK_USER, HOOK_PASS)] };
    expect((await failure(verifyWebhook({ headers: twice, rawBody: hook("charge.paid", { id: "ch_1" }) }, ctx()), hookContract)).code).toBe("invalid_signature");
    expect(fake.requests).toHaveLength(0);
  });

  test("without webhook credentials it relies on the read: a forged charge id is not_found", async () => {
    const c = ctx({ connections: conn({ webhookUser: undefined, webhookPassword: undefined }) });
    expect((await failure(verifyWebhook({ headers: auth(null), rawBody: hook("charge.paid", { id: "ch_forged" }) }, c), hookContract)).code).toBe("not_found");
  });

  test("confirm false needs the credentials, and then answers the payload as unconfirmed", async () => {
    const noCreds = ctx({ connections: conn({ webhookUser: undefined, webhookPassword: undefined }) });
    expect((await failure(verifyWebhook({ headers: {}, rawBody: hook("charge.paid", { id: "ch_1" }), confirm: false }, noCreds), hookContract)).code).toBe("unauthorized");
    const out = await verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: hook("charge.paid", { id: "ch_1", amount: 500, paid_amount: 500, status: "paid", payment_method: "pix" }), confirm: false }, ctx());
    expect(out).toMatchObject({ confirmed: false, payments: [{ id: "ch_1", status: "paid", amountCents: 500, method: "pix" }] });
    fitsContract(out, hookContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("an event naming no charge or order: answered only with credentials", async () => {
    const payload = hook("customer.created", { id: "cus_1" });
    const out = await verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: payload }, ctx());
    expect(out).toMatchObject({ confirmed: false, event: { type: "customer.created" }, payments: [] });
    const noCreds = ctx({ connections: conn({ webhookUser: undefined, webhookPassword: undefined }) });
    expect((await failure(verifyWebhook({ headers: auth(null), rawBody: payload }, noCreds), hookContract)).code).toBe("unauthorized");
  });

  test("a body that is not a Pagar.me webhook is invalid_input", async () => {
    for (const payload of ["not json", "{}", JSON.stringify({ type: "charge.paid", data: {} })])
      expect((await failure(verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: payload }, ctx()), hookContract)).code).toBe("invalid_input");
  });

  test("the re-read fails like any read: 429, nothing listening", async () => {
    fake.script({ path: "/core/v5/charges/*", status: 429 });
    expect((await failure(verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: hook("charge.paid", { id: "ch_1" }) }, ctx()), hookContract)).code).toBe("rate_limited");
    const down = ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) });
    expect((await failure(verifyWebhook({ headers: auth(basic(HOOK_USER, HOOK_PASS)), rawBody: hook("charge.paid", { id: "ch_1" }) }, down), hookContract)).code).toBe("upstream_unavailable");
  });
});

describe("pagarme/refund@2", () => {
  async function paidOne() {
    return { id: await paidCard() };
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
    expect(out).toMatchObject({ status: "refunded", refundedCents: 10000, requestedCents: 10000 });
    fitsContract(out, wholeContract.output);
  });

  test("amountCents refunds that much", async () => {
    expect(await refundV2({ ...(await paidOne()), amountCents: 1050 }, ctx({ stepKey: "run_9:refund" }))).toMatchObject({ status: "partially_refunded", refundedCents: 1050 });
  });
});

// Each node's own <name>.test.json (what `blokctl test` runs in an app, without the fake) passes here too.
describe("the <name>.test.json cases", () => {
  const nodes = ["create-order", "get-charge", "refund", "verify-webhook"];
  for (const node of nodes) {
    const spec = require(`../nodes/v1/pagarme/${node}/${node}.test.json`);
    for (const c of spec.cases)
      test(`${spec.node}: ${c.name}`, async () => {
        const execute = (await import(`../nodes/v1/pagarme/${node}/${node}.ts`)).default;
        const run = execute(c.input, { runId: "run_1", stepKey: `run_1:${node}`, attempt: 1, stepStarts: 1, connections: c.connections ?? spec.connections });
        if (c.expect.error) expect((await run.then(() => null, (e: any) => e))?.code).toBe(c.expect.error);
        else expect(await run).toMatchObject(c.expect.output);
      });
  }
});
