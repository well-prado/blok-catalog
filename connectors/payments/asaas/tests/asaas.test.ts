// The asaas nodes against the fake Asaas API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CARD_DECLINED, CARD_OK, FAKE_KEY, startFakeAsaas } from "../fake/server";
import chargeContract from "../nodes/v1/asaas/create-charge/create-charge.contract.json";
import createCharge from "../nodes/v1/asaas/create-charge/create-charge";
import customerContract from "../nodes/v1/asaas/create-customer/create-customer.contract.json";
import createCustomer from "../nodes/v1/asaas/create-customer/create-customer";
import getContract from "../nodes/v1/asaas/get-charge/get-charge.contract.json";
import getCharge from "../nodes/v1/asaas/get-charge/get-charge";
import refundContract from "../nodes/v1/asaas/refund-charge/refund-charge.contract.json";
import refundCharge from "../nodes/v1/asaas/refund-charge/refund-charge";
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

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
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

  test("an invalid CPF: asaas_refused, in Asaas's words", async () => {
    const e = await failure(createCustomer({ name: "Ana", cpfCnpj: "123" }, ctx()), customerContract);
    expect(e).toMatchObject({ code: "asaas_refused", message: "O CPF/CNPJ informado é inválido." });
  });
});

describe("asaas/create-charge@1", () => {
  test("a Pix charge: value in reais, externalReference from the step key", async () => {
    const cus = await customer();
    const out = await createCharge(pix(cus, { description: "Pedido 42" }), ctx());
    expect(out).toMatchObject({ customer: cus, billingType: "PIX", status: "PENDING", value: 49.9, dueDate: DUE, externalReference: "run_1:charge", description: "Pedido 42", paid: false, deleted: false, refundedValue: 0, bankSlipUrl: null });
    expect(out.chargeId).toStartWith("pay_");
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
    expect(e.code).toBe("asaas_maybe_acted");
    expect(fake.payments.size).toBe(1);

    const again = await createCharge(card(cus), replay());
    expect(again).toMatchObject({ chargeId: [...fake.payments.keys()][0], externalReference: "run_1:charge", paid: true });
    expect(fake.payments.size).toBe(1);
    expect(posts()).toHaveLength(1); // the replay only looked it up
  });

  test("a replayed card charge that Asaas does not list: asaas_maybe_acted, nothing sent", async () => {
    const cus = await customer();
    const e = await failure(createCharge(card(cus), replay()), chargeContract);
    expect(e.code).toBe("asaas_maybe_acted");
    expect(posts()).toHaveLength(0);
    expect(fake.payments.size).toBe(0);
  });

  test("a replayed Pix charge that Asaas does not list is created (a full list shows none)", async () => {
    const out = await createCharge(pix(await customer()), replay());
    expect(out.externalReference).toBe("run_1:charge");
    expect(posts()).toHaveLength(1);
  });

  test("a declined card: asaas_refused, after looking that Asaas kept no charge", async () => {
    const cus = await customer();
    const e = await failure(createCharge({ ...card(cus), creditCardToken: CARD_DECLINED }, ctx()), chargeContract);
    expect(e.code).toBe("asaas_refused");
    expect(e.message).toContain("Transação não autorizada");
    expect(fake.requestsTo("/v3/payments", "GET")).toHaveLength(1);
  });

  test("a due date in the past: asaas_refused", async () => {
    const e = await failure(createCharge(pix(await customer(), { dueDate: "2020-01-01" }), ctx()), chargeContract);
    expect(e).toMatchObject({ code: "asaas_refused", message: "Não é permitido data de vencimento inferior a hoje." });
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

  test("an unknown id: asaas_not_found", async () => {
    expect((await failure(getCharge({ chargeId: "pay_missing" }, ctx()), getContract)).code).toBe("asaas_not_found");
  });

  test("an externalReference nobody used: asaas_not_found", async () => {
    expect((await failure(getCharge({ externalReference: "nope" }, ctx()), getContract)).code).toBe("asaas_not_found");
  });

  test("a dropped read: asaas_unreachable, never maybe_acted", async () => {
    fake.script({ method: "GET", path: "/v3/payments/*", drop: true, times: 2 }); // Bun's fetch may resend a GET once
    expect((await failure(getCharge({ chargeId: "pay_1" }, ctx()), getContract)).code).toBe("asaas_unreachable");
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

  test("a replayed refund that Asaas shows by its description answers it and sends nothing", async () => {
    const id = await paidPix();
    fake.loseNextAnswer();
    expect((await failure(refundCharge({ chargeId: id }, ctx()), refundContract)).code).toBe("asaas_maybe_acted");
    const again = await refundCharge({ chargeId: id }, replay());
    expect(again).toMatchObject({ chargeId: id, status: "REFUNDED", refundedValue: 49.9 });
    expect(fake.requestsTo("/v3/payments/*/refund", "POST")).toHaveLength(1);
  });

  test("a replayed refund Asaas does not show: asaas_maybe_acted, nothing sent", async () => {
    const id = await paidPix();
    const e = await failure(refundCharge({ chargeId: id }, replay()), refundContract);
    expect(e.code).toBe("asaas_maybe_acted");
    expect(fake.requestsTo("/v3/payments/*/refund", "POST")).toHaveLength(0);
  });

  test("an unpaid charge: asaas_refused", async () => {
    const c = await createCharge(pix(await customer()), ctx());
    expect((await failure(refundCharge({ chargeId: c.chargeId }, ctx()), refundContract)).code).toBe("asaas_refused");
  });

  test("an unknown charge: asaas_not_found", async () => {
    expect((await failure(refundCharge({ chargeId: "pay_missing" }, ctx()), refundContract)).code).toBe("asaas_not_found");
  });
});

describe("errors", () => {
  const create = async (c = ctx()) => createCharge(pix("cus_000000000001"), c);

  test("a wrong key: asaas_unauthorized, and the message does not carry it", async () => {
    const e = await failure(create(ctx({ connections: conn({ apiKey: "$aact_wrong_key" }) })), chargeContract);
    expect(e.code).toBe("asaas_unauthorized");
    expect(e.message).not.toContain("wrong_key");
  });

  test("429: asaas_rate_limited", async () => {
    fake.script({ method: "POST", path: "/v3/payments", status: 429 });
    expect((await failure(create(), chargeContract)).code).toBe("asaas_rate_limited");
  });

  test("a 5xx: asaas_maybe_acted", async () => {
    fake.script({ method: "POST", path: "/v3/payments", status: 500, body: { errors: [{ code: "unknow.error", description: "Ocorreu um erro desconhecido. Por favor, tente novamente." }] } });
    expect((await failure(create(), chargeContract)).code).toBe("asaas_maybe_acted");
  });

  test("a dropped connection after the request left: asaas_maybe_acted", async () => {
    fake.script({ method: "POST", path: "/v3/payments", drop: true });
    expect((await failure(create(), chargeContract)).code).toBe("asaas_maybe_acted");
  });

  test("nothing listening: asaas_unreachable, after trying again (a request that never left cannot charge)", async () => {
    const e = await failure(create(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1/v3" }) })), chargeContract);
    expect(e.code).toBe("asaas_unreachable");
  });

  test("no apiKey in the connection: a configuration error, nothing sent", async () => {
    const e: any = await create(ctx({ connections: { asaas: { apiBase: `${fake.url}/v3` } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

describe("asaas/verify-webhook@1", () => {
  test("the right asaas-access-token: verified, no request made", async () => {
    const out = await verifyWebhook({ token: WEBHOOK_TOKEN }, ctx());
    expect(out).toEqual({ verified: true });
    fitsContract(out, webhookContract);
    expect(fake.requests).toHaveLength(0);
  });

  for (const [what, token] of [["a wrong token", "wrong"], ["a longer token", `${WEBHOOK_TOKEN}x`], ["an empty token", ""], ["no header", null]] as const) {
    test(`${what}: asaas_bad_signature`, async () => {
      expect((await failure(verifyWebhook({ token }, ctx()), webhookContract)).code).toBe("asaas_bad_signature");
    });
  }

  test("no webhookToken in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook({ token: WEBHOOK_TOKEN }, ctx({ connections: { asaas: { apiKey: FAKE_KEY } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  });
});
