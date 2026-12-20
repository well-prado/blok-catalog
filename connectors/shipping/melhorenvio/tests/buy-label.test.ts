// melhorenvio/buy-label@1 against the fake Melhor Envio: it spends the balance, so every way a purchase can stop
// half way has a test.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeMelhorEnvio } from "../fake/server";
import contract from "../nodes/v1/melhorenvio/buy-label/buy-label.contract.json";
import execute from "../nodes/v1/melhorenvio/buy-label/buy-label";
import { failure, fits } from "./contract";
import { box, ctxFor, party } from "./helpers";

const fake = startFakeMelhorEnvio();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.state.balanceCents = 10_000;
});
const ctx = ctxFor(fake.url);
const label = { serviceId: 1, from: party("01001-000", "Loja"), to: party("20040-020", "Ana"), volumes: [box], nonCommercial: true };
const paths = () => fake.requests.map((r) => r.path);

test("cart, checkout, generate and print, in that order; generated with the order id, price in cents and label URL", async () => {
  const c = ctx();
  const out = await execute({ ...label, products: [{ name: "Camiseta", quantity: 1, unitaryValueCents: 4990 }], insuranceValueCents: 4990 }, c);
  expect(out).toEqual({
    status: "generated",
    tag: c.stepKey,
    orderId: "9a2b7c1e-1f3d-4c5b-9e8a-000000000001",
    protocol: "ORD-20261201",
    purchaseId: "pur_fake_1",
    priceCents: 2348,
    currency: "BRL",
    labelUrl: "https://melhorenvio.com.br/imprimir/9a2b7c1e-1f3d-4c5b-9e8a-000000000001",
  });
  fits(out, contract.output);
  expect(paths()).toEqual(["/api/v2/me/cart", "/api/v2/me/shipment/checkout", "/api/v2/me/shipment/generate", "/api/v2/me/shipment/print"]);
  expect(fake.state.balanceCents).toBe(10_000 - 2348);
  const cart = fake.requests[0]!.body;
  expect(cart).toMatchObject({
    service: 1,
    from: { name: "Loja", document: "12345678909", state_abbr: "SP", country_id: "BR", postal_code: "01001000" },
    to: { name: "Ana", postal_code: "20040020" },
    products: [{ name: "Camiseta", quantity: 1, unitary_value: 49.9 }],
    volumes: [{ height: 4, width: 12, length: 17, weight: 0.3 }],
    options: { insurance_value: 49.9, receipt: false, own_hand: false, non_commercial: true, platform: "BLOK", tags: [{ tag: c.stepKey, url: null }] },
  });
  expect(fake.requests[1]!.body).toEqual({ orders: [out.orderId] });
  expect(fake.requests[3]!.body).toEqual({ mode: "private", orders: [out.orderId] });
});

test("a step that started before buys nothing and answers maybe_bought with its tag", async () => {
  const c = ctx({ stepStarts: 2, attempt: 2 });
  const out = await execute(label, c);
  expect(out).toEqual({ status: "maybe_bought", tag: c.stepKey });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("reference wins over the step key as the order's tag", async () => {
  const out = await execute({ ...label, reference: "pedido-1042" }, ctx());
  expect(out.tag).toBe("pedido-1042");
  expect(fake.requests[0]!.body.options.tags).toEqual([{ tag: "pedido-1042", url: null }]);
});

test("checkout without an answer: maybe_bought with the order id, not an error, and nothing more is sent", async () => {
  fake.script({ path: "/api/v2/me/shipment/checkout", drop: true });
  const out = await execute(label, ctx());
  expect(out).toMatchObject({ status: "maybe_bought", orderId: expect.any(String) });
  fits(out, contract.output);
  expect(paths()).toEqual(["/api/v2/me/cart", "/api/v2/me/shipment/checkout"]);
});

test("checkout answering 5xx: maybe_bought with the order id", async () => {
  fake.script({ path: "/api/v2/me/shipment/checkout", status: 502 });
  expect(await execute(label, ctx())).toMatchObject({ status: "maybe_bought", orderId: expect.any(String) });
});

test("not enough balance: provider_rejected, the order stays unpaid in the cart", async () => {
  fake.state.balanceCents = 100;
  const e = await failure(execute(label, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("provider_rejected");
  expect(e.message).toContain("Saldo insuficiente");
  expect(e.message).toContain("unpaid");
  expect(fake.state.balanceCents).toBe(100);
});

test("paid, but generate fails: status paid with the order id, not an error", async () => {
  fake.script({ path: "/api/v2/me/shipment/generate", status: 500 });
  const out = await execute(label, ctx());
  expect(out).toMatchObject({ status: "paid", orderId: expect.any(String), purchaseId: "pur_fake_1", priceCents: 2348 });
  expect(out.labelUrl).toBeUndefined();
  expect(paths()).not.toContain("/api/v2/me/shipment/print");
});

test("generated, but print fails: generated without labelUrl", async () => {
  fake.script({ path: "/api/v2/me/shipment/print", status: 500 });
  const out = await execute(label, ctx());
  expect(out.status).toBe("generated");
  expect(out.labelUrl).toBeUndefined();
});

describe("refused before anything is paid", () => {
  test("bad input: invalid_input before any call", async () => {
    for (const bad of [{ volumes: [] }, { nonCommercial: false }, { serviceId: 0 }, { to: { ...label.to, stateAbbr: "Sao Paulo" } }, { to: { ...label.to, postalCode: "123" } }])
      expect((await failure(execute({ ...label, ...bad } as any, ctx()), contract, FAKE_TOKEN)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("the cart refuses: invalid_input, nothing was paid", async () => {
    fake.script({ path: "/api/v2/me/cart", status: 422, body: { message: "The given data was invalid.", errors: { "to.document": ["CPF inválido."] } } });
    const e = await failure(execute(label, ctx()), contract, FAKE_TOKEN);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("nothing was paid");
    expect(paths()).toEqual(["/api/v2/me/cart"]);
  });

  test("the cart answers 5xx: upstream_unavailable, nothing was paid, no checkout", async () => {
    fake.script({ path: "/api/v2/me/cart", status: 503 });
    expect((await failure(execute(label, ctx()), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    expect(paths()).toEqual(["/api/v2/me/cart"]);
  });

  test("checkout 429: rate_limited, nothing was paid", async () => {
    fake.script({ path: "/api/v2/me/shipment/checkout", status: 429 });
    expect((await failure(execute(label, ctx()), contract, FAKE_TOKEN)).code).toBe("rate_limited");
    expect(fake.state.balanceCents).toBe(10_000);
  });
});
