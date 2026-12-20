// The recipe ejected into a real app with the asaas connector, run under blokctl dev --workers against the fake
// Asaas: the checkout answers the Pix copia e cola and QR, and Asaas's webhook marks the order paid once.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_KEY, fakePixImage, fakePixPayload, startFakeAsaas } from "../../../connectors/payments/asaas/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const WEBHOOK_TOKEN = "recipe-webhook-token-0123456789abcdef";
const CPF = "529.982.247-25";

describe.skipIf(!hasBlokctl)("pix-checkout", () => {
  const asaas = startFakeAsaas();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("pix-checkout", {
      connections: { asaas: { provider: "asaas", fields: { apiKey: FAKE_KEY, webhookToken: WEBHOOK_TOKEN, apiBase: `${asaas.url}/v3` } } },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    asaas.stop();
  });

  let keys = 0;
  const checkout = async (user: string, over: Record<string, unknown> = {}, key = `key-${++keys}`) => {
    const res = await fetch(`${app.url}/checkout/pix`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer dev:${user}`, "idempotency-key": key },
      body: JSON.stringify({ orderId: `order-${user}`, amountCents: 4990, description: `Pedido de ${user}`, buyer: { name: "Ana Souza", document: CPF, email: "ana@example.com" }, ...over }),
    });
    return { status: res.status, body: await res.json() };
  };
  const order = async (id: string, user: string) => {
    const res = await fetch(`${app.url}/checkout/pix/${id}`, { headers: { authorization: `Bearer dev:${user}` } });
    return { status: res.status, body: await res.json() };
  };
  const webhook = (event: string, chargeId: string, token = WEBHOOK_TOKEN) =>
    fetch(`${app.url}/webhooks/asaas`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { "asaas-access-token": token } : {}) },
      body: JSON.stringify({ id: `evt_${event}_${chargeId}`, event, dateCreated: "2026-12-20 10:00:00", payment: { id: chargeId, status: "RECEIVED", value: 49.9 } }),
    });
  const chargesFor = (orderId: string) => [...asaas.payments.values()].filter((p) => p.externalReference === `order:${orderId}`);

  test("the checkout charges R$ 49,90 by Pix and answers its copia e cola and QR; the webhook marks it paid", async () => {
    const res = await checkout("ana");
    expect(res.status).toBe(201);
    const [charge] = chargesFor("order-ana");
    expect(charge).toMatchObject({ billingType: "PIX", value: 49.9, description: "Pedido de ana" });
    expect(res.body).toEqual({
      orderId: "order-ana",
      status: "pending",
      amountCents: 4990,
      chargeId: charge.id,
      copiaECola: fakePixPayload(charge.id),
      qrCodePng: fakePixImage(charge.id),
      expiresAt: expect.any(String),
      invoiceUrl: charge.invoiceUrl,
    });
    expect(asaas.customers.get(charge.customer)).toMatchObject({ cpfCnpj: "52998224725", email: "ana@example.com", externalReference: "buyer:ana:52998224725" });
    expect((await order("order-ana", "ana")).body).toMatchObject({ status: "pending", copiaECola: fakePixPayload(charge.id), paidAt: null });

    const paid = await webhook("PAYMENT_RECEIVED", charge.id);
    expect(paid.status).toBe(200);
    expect(await paid.json()).toMatchObject({ received: true, changed: 1 });
    expect((await order("order-ana", "ana")).body).toMatchObject({ status: "paid", paidAt: expect.any(String) });
  }, 20_000);

  test("the webhook delivered again, or as both RECEIVED and CONFIRMED, marks it paid once", async () => {
    const { body } = await checkout("dup");
    expect(await (await webhook("PAYMENT_CONFIRMED", body.chargeId)).json()).toMatchObject({ changed: 1 });
    const paidAt = (await order("order-dup", "dup")).body.paidAt;
    for (const event of ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"]) {
      const again = await webhook(event, body.chargeId);
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({ changed: 0 });
    }
    expect((await order("order-dup", "dup")).body).toMatchObject({ status: "paid", paidAt });
    expect(await (await webhook("PAYMENT_REFUNDED", body.chargeId)).json()).toMatchObject({ changed: 1 });
    expect((await order("order-dup", "dup")).body.status).toBe("refunded");
  }, 20_000);

  test("a webhook without the access token, or with another, is a 401 and changes nothing", async () => {
    const { body } = await checkout("forged");
    expect((await webhook("PAYMENT_RECEIVED", body.chargeId, "not-the-token-0123456789abcdefghij")).status).toBe(401);
    expect((await webhook("PAYMENT_RECEIVED", body.chargeId, "")).status).toBe(401);
    expect((await order("order-forged", "forged")).body.status).toBe("pending");
  }, 20_000);

  test("the same Idempotency-Key answers the first checkout; another key for the same order is a 409; neither charges again", async () => {
    const first = await checkout("idem", {}, "same-key");
    const again = await checkout("idem", {}, "same-key");
    expect(again).toEqual(first);
    expect((await checkout("idem", {}, "other-key")).status).toBe(409);
    expect(chargesFor("order-idem")).toHaveLength(1);
    expect(asaas.requestsTo("/v3/customers", "POST").filter((r: any) => r.body?.externalReference === "buyer:idem:52998224725")).toHaveLength(1);
  }, 20_000);

  test("a returning buyer keeps one Asaas customer", async () => {
    await checkout("again", { orderId: "again-1" });
    await checkout("again", { orderId: "again-2" });
    const [a, b] = [chargesFor("again-1")[0], chargesFor("again-2")[0]];
    expect(a.customer).toBe(b.customer);
  }, 20_000);

  test("a route without Idempotency-Key, an invalid CPF or a value under R$ 5,00 charges nothing", async () => {
    const before = asaas.payments.size;
    const noKey = await fetch(`${app.url}/checkout/pix`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer dev:nokey" },
      body: JSON.stringify({ orderId: "x", amountCents: 4990, description: "x", buyer: { name: "Ana", document: CPF } }),
    });
    expect(noKey.status).toBe(400);
    expect((await checkout("badcpf", { buyer: { name: "Ana", document: "529.982.247-24" } })).status).toBe(422);
    expect((await checkout("cheap", { amountCents: 499 })).status).toBe(400);
    expect(asaas.payments.size).toBe(before);
    expect((await order("order-badcpf", "badcpf")).status).toBe(404);
  }, 20_000);

  test("another user cannot read the order", async () => {
    await checkout("owner");
    expect((await order("order-owner", "intruder")).status).toBe(404);
  }, 20_000);

  test("Asaas refusing the key fails the checkout for good and frees the order id", async () => {
    asaas.script({ method: "POST", path: "/v3/payments", status: 401, body: { errors: [{ code: "invalid_access_token", description: "A chave de API fornecida é inválida" }] } });
    expect((await checkout("refused")).status).toBe(502);
    expect((await order("order-refused", "refused")).status).toBe(404);
    expect((await checkout("refused")).status).toBe(201);
  }, 20_000);

  test("while Asaas is down the checkout is retried in the background into one charge", async () => {
    asaas.script({ method: "POST", path: "/v3/payments", status: 503, times: 2 });
    const res = await checkout("outage");
    expect([202, 503]).toContain(res.status);
    const done = await eventually(async () => {
      const { body } = await order("order-outage", "outage");
      return body.status === "pending" && body;
    }, 30_000);
    expect(chargesFor("order-outage").map((p) => p.id)).toEqual([done.chargeId]);
    expect(done.copiaECola).toBe(fakePixPayload(done.chargeId));
  }, 40_000);
});
