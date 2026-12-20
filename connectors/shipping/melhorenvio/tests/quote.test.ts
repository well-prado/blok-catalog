// melhorenvio/quote@1 against the fake Melhor Envio.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeMelhorEnvio } from "../fake/server";
import contract from "../nodes/v1/melhorenvio/quote/quote.contract.json";
import execute from "../nodes/v1/melhorenvio/quote/quote";
import { failure, fits } from "./contract";
import { box, ctxFor, UA } from "./helpers";

const fake = startFakeMelhorEnvio();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const route = { from: { postalCode: "01001-000" }, to: { postalCode: "20040-020" } };

test("quotes a package: the exact request, and every service normalized to cents", async () => {
  const out = await execute({ ...route, package: box, insuranceValueCents: 15050, receipt: true }, ctx());
  expect(out).toEqual({
    quotes: [
      { serviceId: 1, carrier: "Correios", service: "PAC", priceCents: 2348, currency: "BRL", deliveryDays: 7 },
      { serviceId: 2, carrier: "Correios", service: "SEDEX", priceCents: 4190, currency: "BRL", deliveryDays: 2 },
      { serviceId: 3, carrier: "Jadlog", service: ".Package", currency: "BRL", error: "Transportadora não atende este trecho." },
    ],
  });
  fits(out, contract.output);
  for (const q of out.quotes) if (q.priceCents !== undefined) expect(Number.isInteger(q.priceCents)).toBe(true);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/api/v2/me/shipment/calculate" });
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(r.headers.get("user-agent")).toBe(UA);
  expect(r.body).toEqual({
    from: { postal_code: "01001000" },
    to: { postal_code: "20040020" },
    package: { height: 4, width: 12, length: 17, weight: 0.3 },
    options: { insurance_value: 150.5, receipt: true, own_hand: false },
  });
});

test("quotes products, and one service asked answers one object, still a list", async () => {
  const out = await execute({ ...route, products: [{ ...box, id: "sku-1", quantity: 2, insuranceValueCents: 4990 }], services: [2] }, ctx());
  expect(out.quotes).toEqual([{ serviceId: 2, carrier: "Correios", service: "SEDEX", priceCents: 4190, currency: "BRL", deliveryDays: 2 }]);
  expect(fake.requests[0]!.body).toMatchObject({
    products: [{ id: "sku-1", height: 4, width: 12, length: 17, weight: 0.3, insurance_value: 49.9, quantity: 2 }],
    services: "2",
  });
});

test("both package and products, or a weight that is not whole grams: invalid_input before any call", async () => {
  for (const bad of [{ package: box, products: [box] }, { package: { ...box, weightGrams: 0.5 } }, { package: { ...box, heightCm: 0 } }])
    expect((await failure(execute({ ...route, ...bad } as any, ctx()), contract, FAKE_TOKEN)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a 422 from Melhor Envio: invalid_input with its field message", async () => {
  fake.script({ path: "/api/v2/me/shipment/calculate", status: 422, body: { message: "The given data was invalid.", errors: { "to.postal_code": ["CEP inválido."] } } });
  const e = await failure(execute({ ...route, package: box }, ctx()), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "invalid_input", message: "The given data was invalid.: to.postal_code: CEP inválido." });
});
