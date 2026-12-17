// The recipe ejected into a real app with the asaas connector, run under blokctl dev --workers against the fake
// Asaas. The sweep runs every minute here (every hour as shipped), so the charge test waits for one tick.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_KEY, startFakeAsaas } from "../../../connectors/payments/asaas/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const WEBHOOK_TOKEN = "recipe-webhook-token-0123456789abcdef";
const today = new Date().toISOString().slice(0, 10); // SQLite's CURRENT_DATE is UTC
const nextMonthOn = (day: number) => {
  const [y, m] = today.split("-").map(Number);
  const [ny, nm] = m === 12 ? [y + 1, 1] : [y, m + 1];
  return `${ny}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

describe.skipIf(!hasBlokctl)("recurring-billing", () => {
  const asaas = startFakeAsaas();
  let app: RecipeApp;
  let customer: string;
  beforeAll(async () => {
    app = await recipeApp("recurring-billing", {
      connections: { asaas: { provider: "asaas", fields: { apiKey: FAKE_KEY, webhookToken: WEBHOOK_TOKEN, apiBase: `${asaas.url}/v3` } } },
      workers: true,
      edit: (dir) => {
        const file = join(dir, "workflows/v1/billing/sweep/sweep.json");
        writeFileSync(file, readFileSync(file, "utf8").replace('"0 * * * *"', '"* * * * *"'));
      },
    });
    const created = await fetch(`${asaas.url}/v3/customers`, {
      method: "POST",
      headers: { access_token: FAKE_KEY, "content-type": "application/json" },
      body: JSON.stringify({ name: "Ana", cpfCnpj: "24971563792" }),
    }).then((r) => r.json());
    customer = created.id;
  }, 60_000);
  afterAll(() => {
    app?.stop();
    asaas.stop();
  });

  const call = async (method: string, path: string, user: string, body?: unknown) => {
    const headers = { "content-type": "application/json", authorization: `Bearer dev:${user}` };
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const plan = (over: Record<string, unknown> = {}) => ({ customer, billingType: "PIX", valueCents: 4990, dayOfMonth: 10, ...over });

  test("a plan under R$ 5,00, past day 28 or on a card is a 400; another user's id is a 404", async () => {
    expect((await call("PUT", "/subscriptions/bad1", "ana", plan({ valueCents: 499 }))).status).toBe(400);
    expect((await call("PUT", "/subscriptions/bad2", "ana", plan({ dayOfMonth: 31 }))).status).toBe(400);
    expect((await call("PUT", "/subscriptions/bad3", "ana", plan({ billingType: "CREDIT_CARD" }))).status).toBe(400);
    expect((await call("PUT", "/subscriptions/taken", "ana", plan())).status).toBe(200);
    expect((await call("PUT", "/subscriptions/taken", "bia", plan({ valueCents: 500 }))).status).toBe(404);
    expect((await call("GET", "/subscriptions/taken", "bia")).status).toBe(404);
    expect((await call("DELETE", "/subscriptions/taken", "ana")).body).toEqual({ id: "taken", status: "canceled" });
  });

  test("the sweep charges a due subscription once, though Asaas fails the first try, and moves it a month on", async () => {
    asaas.script({ method: "POST", path: "/v3/payments", status: 503 });
    const sub = await call("PUT", "/subscriptions/s1", "ana", plan());
    expect(sub).toMatchObject({ status: 200, body: { id: "s1", nextDue: today, status: "active" } });
    await call("PUT", "/subscriptions/gone", "ana", plan());
    await call("DELETE", "/subscriptions/gone", "ana");

    const charged = await eventually(async () => {
      const { body } = await call("GET", "/subscriptions/s1", "ana");
      return body.charges?.[0]?.chargeId && body;
    }, 80_000);
    expect(charged.subscription.nextDue).toBe(nextMonthOn(10));
    expect(charged.charges).toEqual([{ dueDate: today, chargeId: expect.stringMatching(/^pay_/), status: "PENDING", invoiceUrl: expect.any(String) }]);
    const made = [...asaas.payments.values()].filter((p) => p.externalReference === `sub:s1:${today}`);
    expect(made.map((p) => [p.value, p.dueDate, p.billingType])).toEqual([[49.9, today, "PIX"]]);
    expect([...asaas.payments.values()].some((p) => p.externalReference?.startsWith("sub:gone:"))).toBe(false);
  }, 90_000);

  test("Asaas's webhook keeps the charge's status, and one without the token is refused", async () => {
    const { body } = await call("GET", "/subscriptions/s1", "ana");
    const chargeId = body.charges[0].chargeId;
    const hook = (token: string) =>
      fetch(`${app.url}/webhooks/asaas`, {
        method: "POST",
        headers: { "content-type": "application/json", "asaas-access-token": token },
        body: JSON.stringify({ event: "PAYMENT_RECEIVED", payment: { id: chargeId, status: "RECEIVED" } }),
      });
    expect((await hook("not-the-token")).status).toBe(401);
    expect((await call("GET", "/subscriptions/s1", "ana")).body.charges[0].status).toBe("PENDING");
    expect((await hook(WEBHOOK_TOKEN)).status).toBe(200);
    expect((await call("GET", "/subscriptions/s1", "ana")).body.charges[0].status).toBe("RECEIVED");
  });
});
