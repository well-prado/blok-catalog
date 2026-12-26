// The asaas nodes against the fake Asaas API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CARD_DECLINED, CARD_OK, FAKE_KEY, fakePixImage, fakePixPayload, startFakeAsaas } from "../fake/server";
import chargeContract from "../nodes/v1/asaas/create-charge/create-charge.contract.json";
import createCharge from "../nodes/v1/asaas/create-charge/create-charge";
import customerContract from "../nodes/v1/asaas/create-customer/create-customer.contract.json";
import createCustomer from "../nodes/v1/asaas/create-customer/create-customer";
import getContract from "../nodes/v1/asaas/get-charge/get-charge.contract.json";
import getCharge from "../nodes/v1/asaas/get-charge/get-charge";
import pixContract from "../nodes/v1/asaas/get-pix-qrcode/get-pix-qrcode.contract.json";
import getPixQrCode from "../nodes/v1/asaas/get-pix-qrcode/get-pix-qrcode";
import refundContract from "../nodes/v1/asaas/refund-charge/refund-charge.contract.json";
import refundCharge from "../nodes/v1/asaas/refund-charge/refund-charge";
import wholeContract from "../nodes/v2/asaas/refund-charge/refund-charge.contract.json";
import refundV2 from "../nodes/v2/asaas/refund-charge/refund-charge";
import webhookContract from "../nodes/v1/asaas/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/asaas/verify-webhook/verify-webhook";

const fake = startFakeAsaas();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const WEBHOOK_TOKEN = "fake-asaas-webhook-token-0123456789abcdef";
const DUE = "2099-01-10";
const conn = (over: Record<string, unknown> = {}) => ({ asaas: { apiKey: FAKE_KEY, webhookToken: WEBHOOK_TOKEN, apiBase: `${fake.url}/v3`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:charge",
  attempt: 1,
  stepStarts: 1,
  connections: conn(),
  ...over,
});
const replay = (over: Record<string, unknown> = {}) => ctx({ attempt: 2, stepStarts: 2, ...over });

// The thrown error, checked for a code its contract declares, retryable as it says, and never carrying a secret.
async function failure(p: Promise<unknown>, contract: { errors: string[]; retryable?: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe((contract.retryable ?? []).includes(e.code));
  for (const secret of [FAKE_KEY, WEBHOOK_TOKEN]) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

async function customer() {
  const c = await createCustomer({ name: "Ana Souza", cpfCnpj: "123.456.789-09" }, ctx({ stepKey: "run_0:customer" }));
  fake.requests.length = 0;
  return c.customerId;
}
const pix = (cus: string, over: Record<string, unknown> = {}) => ({ customer: cus, billingType: "PIX" as const, value: 49.9, dueDate: DUE, ...over });
const card = (cus: string) => ({ customer: cus, billingType: "CREDIT_CARD" as const, value: 49.9, dueDate: DUE, creditCardToken: CARD_OK, remoteIp: "203.0.113.7" });
const posts = () => fake.requestsTo("/v3/payments", "POST");

describe("asaas/create-customer@1", () => {
  test("creates the customer with the key in access_token and the step key as externalReference", async () => {
    const out = await createCustomer({ name: "Ana Souza", cpfCnpj: "123.456.789-09", email: "ana@example.com" }, ctx({ stepKey: "run_1:customer" }));
    expect(out).toEqual({ customerId: "cus_000000000001", name: "Ana Souza", cpfCnpj: "12345678909", email: "ana@example.com", externalReference: "run_1:customer" });
    fitsContract(out, customerContract);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/v3/customers", body: { name: "Ana Souza", cpfCnpj: "123.456.789-09", email: "ana@example.com", externalReference: "run_1:customer" } });
    expect(r.headers.get("access_token")).toBe(FAKE_KEY);
  });

  test("a replayed step finds the customer by externalReference and creates none", async () => {
    const first = await createCustomer({ name: "Ana", cpfCnpj: "12345678909", externalReference: "user_1" }, ctx());
    const again = await createCustomer({ name: "Ana", cpfCnpj: "12345678909", externalReference: "user_1" }, replay());
    expect(again).toEqual(first);
    expect(fake.customers.size).toBe(1);
    expect(fake.requests.at(-1)!.query.get("externalReference")).toBe("user_1");
  });

  test("a replayed step that finds none creates it", async () => {
    await createCustomer({ name: "Ana", cpfCnpj: "12345678909" }, replay());
    expect(fake.customers.size).toBe(1);
  });

  test("an invalid CPF: invalid_input, in Asaas's words", async () => {
    const e = await failure(createCustomer({ name: "Ana", cpfCnpj: "123" }, ctx()), customerContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "O CPF/CNPJ informado é inválido." });
  });
});

describe("asaas/create-charge@1", () => {
  test("a Pix charge: value in reais, externalReference from the step key", async () => {
    const cus = await customer();
    const out = await createCharge(pix(cus, { description: "Pedido 42" }), ctx());
    expect(out).toMatchObject({ customer: cus, billingType: "PIX", status: "PENDING", value: 49.9, dueDate: DUE, externalReference: "run_1:charge", description: "Pedido 42", paid: false, deleted: false, refundedValue: 0, bankSlipUrl: null });
    expect(out.chargeId).toStartWith("pay_");
    expect(out).toMatchObject({ id: out.chargeId, provider: "asaas" });
    expect(out.invoiceUrl).toContain(out.chargeId);
    fitsContract(out, chargeContract);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.body).toEqual({ customer: cus, billingType: "PIX", value: 49.9, dueDate: DUE, description: "Pedido 42", externalReference: "run_1:charge" });
  });

  test("a boleto answers its bankSlipUrl", async () => {
    const out = await createCharge(pix(await customer(), { billingType: "BOLETO" }), ctx());
    expect(out.bankSlipUrl).toContain(out.chargeId);
  });

  test("a card token charges and answers paid, with the buyer's remoteIp", async () => {
    const out = await createCharge(card(await customer()), ctx());
    expect(out).toMatchObject({ billingType: "CREDIT_CARD", status: "CONFIRMED", paid: true });
    expect(posts()[0]!.body).toMatchObject({ creditCardToken: CARD_OK, remoteIp: "203.0.113.7" });
  });

  test("an externalReference given is kept", async () => {
    const out = await createCharge(pix(await customer(), { externalReference: "order_42" }), ctx());
    expect(out.externalReference).toBe("order_42");
  });

  test("a retried create (same stepKey, stepStarts 2) never makes a second charge", async () => {
    const cus = await customer();
    fake.loseNextAnswer(); // the first start reaches Asaas, which creates the charge; the answer is lost
    const e = await failure(createCharge(card(cus), ctx()), chargeContract);
    expect(e.code).toBe("timeout");
    expect(chargeContract.retryable).not.toContain("timeout"); // Asaas takes no idempotency key
    expect(fake.payments.size).toBe(1);

    const again = await createCharge(card(cus), replay());
    expect(again).toMatchObject({ chargeId: [...fake.payments.keys()][0], externalReference: "run_1:charge", paid: true });
    expect(fake.payments.size).toBe(1);
    expect(posts()).toHaveLength(1); // the replay only looked it up
  });

  test("a replayed card charge that Asaas does not list: timeout, nothing sent", async () => {
    const cus = await customer();
    const e = await failure(createCharge(card(cus), replay()), chargeContract);
    expect(e.code).toBe("timeout");
    expect(posts()).toHaveLength(0);
    expect(fake.payments.size).toBe(0);
  });

  test("a replayed Pix charge that Asaas does not list is created (a full list shows none)", async () => {
    const out = await createCharge(pix(await customer()), replay());
    expect(out.externalReference).toBe("run_1:charge");
    expect(posts()).toHaveLength(1);
  });

  test("a declined card: provider_rejected, after looking that Asaas kept no charge", async () => {
    const cus = await customer();
    const e = await failure(createCharge({ ...card(cus), creditCardToken: CARD_DECLINED }, ctx()), chargeContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("Transação não autorizada");
    expect(fake.requestsTo("/v3/payments", "GET")).toHaveLength(1);
  });

  test("a due date in the past: invalid_input", async () => {
    const e = await failure(createCharge(pix(await customer(), { dueDate: "2020-01-01" }), ctx()), chargeContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Não é permitido data de vencimento inferior a hoje." });
  });
});

describe("asaas/get-charge@1", () => {
  test("by id", async () => {
    const made = await createCharge(pix(await customer()), ctx());
    const out = await getCharge({ chargeId: made.chargeId }, ctx());
    expect(out).toEqual(made);
    fitsContract(out, getContract);
  });

  test("by externalReference", async () => {
    const made = await createCharge(pix(await customer(), { externalReference: "order_42" }), ctx());
    expect(await getCharge({ externalReference: "order_42" }, ctx())).toEqual(made);
  });

  test("payment/get@1 names: id as chargeId", async () => {
    const made = await createCharge(pix(await customer()), ctx());
    expect(await getCharge({ id: made.id }, ctx())).toEqual(made);
  });

  test("neither an id nor an externalReference: invalid_input, nothing sent", async () => {
    expect((await failure(getCharge({}, ctx()), getContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unknown id: not_found", async () => {
    expect((await failure(getCharge({ chargeId: "pay_missing" }, ctx()), getContract)).code).toBe("not_found");
  });

  test("an externalReference nobody used: not_found", async () => {
    expect((await failure(getCharge({ externalReference: "nope" }, ctx()), getContract)).code).toBe("not_found");
  });

  test("a dropped read: upstream_unavailable, never timeout", async () => {
    fake.script({ method: "GET", path: "/v3/payments/*", drop: true, times: 2 }); // Bun's fetch may resend a GET once
    expect((await failure(getCharge({ chargeId: "pay_1" }, ctx()), getContract)).code).toBe("upstream_unavailable");
  });
});

describe("asaas/get-pix-qrcode@1", () => {
  test("a Pix charge's copia e cola, QR image and expiry, read with the key", async () => {
    const made = await createCharge(pix(await customer()), ctx());
    const out = await getPixQrCode({ chargeId: made.chargeId }, ctx());
    expect(out).toEqual({ chargeId: made.chargeId, payload: fakePixPayload(made.chargeId), encodedImage: fakePixImage(made.chargeId), expirationDate: `${DUE} 23:59:59` });
    fitsContract(out!, pixContract);
    const [req] = fake.requestsTo(`/v3/payments/${made.chargeId}/pixQrCode`, "GET");
    expect(req?.headers.get("access_token")).toBe(FAKE_KEY);
  });

  test("id names the charge too", async () => {
    const made = await createCharge(pix(await customer()), ctx());
    expect((await getPixQrCode({ id: made.id }, ctx()))?.payload).toBe(fakePixPayload(made.chargeId));
  });

  test("a card charge has no Pix: invalid_input, in Asaas's words", async () => {
    const made = await createCharge(card(await customer()), ctx());
    const e = await failure(getPixQrCode({ chargeId: made.chargeId }, ctx()), pixContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("QR Code Pix");
  });

  test("an unknown charge: not_found; no id: invalid_input, nothing sent", async () => {
    expect((await failure(getPixQrCode({ chargeId: "pay_missing" }, ctx()), pixContract)).code).toBe("not_found");
    fake.requests.length = 0;
    expect((await failure(getPixQrCode({}, ctx()), pixContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("429 and 5xx: rate_limited and upstream_unavailable, both retryable", async () => {
    fake.script({ method: "GET", path: "/v3/payments/pay_1/pixQrCode", status: 429 });
    expect((await failure(getPixQrCode({ chargeId: "pay_1" }, ctx()), pixContract)).code).toBe("rate_limited");
    fake.script({ method: "GET", path: "/v3/payments/pay_1/pixQrCode", status: 503 });
    expect((await failure(getPixQrCode({ chargeId: "pay_1" }, ctx()), pixContract)).code).toBe("upstream_unavailable");
  });
});

describe("asaas/refund-charge@1", () => {
  async function paidPix(value = 49.9) {
    const c = await createCharge(pix(await customer(), { value }), ctx({ stepKey: "run_0:charge" }));
    await fake.pay(c.chargeId);
    fake.requests.length = 0;
    return c.chargeId;
  }

  test("refunds a paid charge in full, with the step key as the refund's description", async () => {
    const id = await paidPix();
    const out = await refundCharge({ chargeId: id }, ctx({ stepKey: "run_1:refund" }));
    expect(out).toMatchObject({ chargeId: id, status: "REFUNDED", refundedValue: 49.9 });
    fitsContract(out, refundContract);
    expect(fake.requests[0]).toMatchObject({ method: "POST", path: `/v3/payments/${id}/refund`, body: { description: "run_1:refund" } });
  });

  test("a partial refund sends its value in reais", async () => {
    const id = await paidPix();
    const out = await refundCharge({ chargeId: id, value: 10.5, description: "devolução" }, ctx());
    expect(out).toMatchObject({ status: "RECEIVED", refundedValue: 10.5 });
    expect(fake.requests[0]!.body).toEqual({ value: 10.5, description: "devolução" });
  });

  test("payment/refund@1 names: id and amountCents (centavos) as chargeId and value", async () => {
    const id = await paidPix();
    const out = await refundCharge({ id, amountCents: 1050 }, ctx({ stepKey: "run_1:refund" }));
    expect(out).toMatchObject({ id, provider: "asaas", status: "RECEIVED", refundedValue: 10.5 });
    expect(fake.requests[0]!.body).toEqual({ value: 10.5, description: "run_1:refund" });
  });

  test("a replayed refund that Asaas shows by its description answers it and sends nothing", async () => {
    const id = await paidPix();
    fake.loseNextAnswer();
    expect((await failure(refundCharge({ chargeId: id }, ctx()), refundContract)).code).toBe("timeout");
    const again = await refundCharge({ chargeId: id }, replay());
    expect(again).toMatchObject({ chargeId: id, status: "REFUNDED", refundedValue: 49.9 });
    expect(fake.requestsTo("/v3/payments/*/refund", "POST")).toHaveLength(1);
  });

  test("a replayed refund Asaas does not show: timeout, nothing sent", async () => {
    const id = await paidPix();
    const e = await failure(refundCharge({ chargeId: id }, replay()), refundContract);
    expect(e.code).toBe("timeout");
    expect(fake.requestsTo("/v3/payments/*/refund", "POST")).toHaveLength(0);
  });

  test("an unpaid charge: provider_rejected, though Asaas's code is not invalid_action", async () => {
    const c = await createCharge(pix(await customer()), ctx());
    expect((await failure(refundCharge({ chargeId: c.chargeId }, ctx()), refundContract)).code).toBe("provider_rejected");
  });

  test("an unknown charge: not_found", async () => {
    expect((await failure(refundCharge({ chargeId: "pay_missing" }, ctx()), refundContract)).code).toBe("not_found");
  });
});

describe("errors", () => {
  const create = async (c = ctx()) => createCharge(pix("cus_000000000001"), c);

  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const e = await failure(create(ctx({ connections: conn({ apiKey: "$aact_wrong_key" }) })), chargeContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong_key");
  });

  test("429: rate_limited", async () => {
    fake.script({ method: "POST", path: "/v3/payments", status: 429 });
    expect((await failure(create(), chargeContract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable (retryable: a retried step looks it up before sending)", async () => {
    fake.script({ method: "POST", path: "/v3/payments", status: 500, body: { errors: [{ code: "unknow.error", description: "Ocorreu um erro desconhecido. Por favor, tente novamente." }] } });
    expect((await failure(create(), chargeContract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection after the request left: timeout, not retryable", async () => {
    fake.script({ method: "POST", path: "/v3/payments", drop: true });
    expect((await failure(create(), chargeContract)).code).toBe("timeout");
  });

  test("nothing listening: upstream_unavailable, after trying again (a request that never left cannot charge)", async () => {
    const e = await failure(create(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1/v3" }) })), chargeContract);
    expect(e.code).toBe("upstream_unavailable");
  });

  test("no apiKey in the connection: unauthorized, nothing sent", async () => {
    const e = await failure(create(ctx({ connections: { asaas: { apiBase: `${fake.url}/v3` } } })), chargeContract);
    expect(e.code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("asaas/verify-webhook@1", () => {
  test("the right asaas-access-token: verified, no request made", async () => {
    const out = await verifyWebhook({ token: WEBHOOK_TOKEN }, ctx());
    expect(out).toEqual({ verified: true, valid: true, event: null });
    fitsContract(out, webhookContract);
    expect(fake.requests).toHaveLength(0);
  });

  for (const [what, token] of [["a wrong token", "wrong"], ["a longer token", `${WEBHOOK_TOKEN}x`], ["an empty token", ""], ["no header", null]] as const) {
    test(`${what}: invalid_signature`, async () => {
      expect((await failure(verifyWebhook({ token }, ctx()), webhookContract)).code).toBe("invalid_signature");
    });
  }

  test("payment/verify-webhook@1 names: the token from headers (any case), rawBody as the event", async () => {
    const body = JSON.stringify({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", status: "RECEIVED" } });
    const out = await verifyWebhook({ headers: { "Asaas-Access-Token": WEBHOOK_TOKEN }, rawBody: body }, ctx());
    expect(out).toEqual({ verified: true, valid: true, event: JSON.parse(body) });
    const e = await failure(verifyWebhook({ headers: { "asaas-access-token": "wrong" }, rawBody: body }, ctx()), webhookContract);
    expect(e.code).toBe("invalid_signature");
  });

  test("no webhookToken in the connection: unauthorized", async () => {
    const e = await failure(verifyWebhook({ token: WEBHOOK_TOKEN }, ctx({ connections: { asaas: { apiKey: FAKE_KEY } } })), webhookContract);
    expect(e.code).toBe("unauthorized");
  });
});

describe("a card refund asked seconds after the charge", () => {
  const nodes = [
    ["asaas/refund-charge@1", refundContract, (id: string, c: any) => refundCharge({ id }, c)],
    ["asaas/refund-charge@2", wholeContract, (id: string, c: any) => refundV2({ id, full: true }, c)],
  ] as const;
  for (const [name, contract, refund] of nodes)
    test(`${name}: rate_limited with a wait of 5 s, counted as nothing done, and the retry refunds`, async () => {
      const { chargeId } = await createCharge(card(await customer()), ctx());
      fake.refuseRefundsTooSoon(1);
      const e = await failure(refund(chargeId, ctx()), contract);
      expect([e.code, (e as any).retryAfterMs]).toEqual(["rate_limited", 5000]);
      expect(contract.nothingDone).toContain("rate_limited"); // so BLOK does not count that start
      expect(await refund(chargeId, ctx({ attempt: 2 }))).toMatchObject({ status: "REFUNDED", refundedValue: 49.9 });
    });
});

describe("asaas/refund-charge@2", () => {
  async function paidOne() {
    const c = await createCharge(pix(await customer()), ctx({ stepKey: "run_0:charge" }));
    await fake.pay(c.chargeId);
    fake.requests.length = 0;
    return { id: c.chargeId };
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
    expect(out).toMatchObject({ status: "REFUNDED", refundedValue: 49.9 });
    fitsContract(out, wholeContract);
  });

  test("amountCents refunds that much", async () => {
    expect(await refundV2({ ...(await paidOne()), amountCents: 1050 }, ctx({ stepKey: "run_9:refund" }))).toMatchObject({ status: "RECEIVED", refundedValue: 10.5 });
  });
});
