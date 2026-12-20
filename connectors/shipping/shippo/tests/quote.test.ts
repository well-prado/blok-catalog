// shippo/quote@1 against the fake Shippo.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeShippo } from "../fake/server";
import contract from "../nodes/v1/shippo/quote/quote.contract.json";
import execute from "../nodes/v1/shippo/quote/quote";
import { failure, fits } from "./contract";
import { ctx, shipment } from "./helpers";

const fake = startFakeShippo();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

test("rates a shipment synchronously: the exact request, rates in integer cents", async () => {
  const out = await execute(shipment, ctx(fake.url));
  expect(out).toEqual({
    shipmentId: expect.stringMatching(/^[0-9a-f]{32}$/),
    quotes: [
      { rateId: expect.any(String), carrier: "USPS", service: "Ground Advantage", serviceToken: "usps_ground_advantage", priceCents: 550, currency: "USD", deliveryDays: 4 },
      { rateId: expect.any(String), carrier: "USPS", service: "Priority Mail Express", serviceToken: "usps_priority_express", priceCents: 2845, currency: "USD", deliveryDays: 1 },
    ],
    messages: ["FedEx: FedEx account not connected"],
  });
  fits(out, contract.output);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/shipments" });
  expect(r.headers.get("authorization")).toBe(`ShippoToken ${FAKE_TOKEN}`);
  expect(r.body).toEqual({
    address_from: shipment.from,
    address_to: shipment.to,
    parcels: [{ length: "20", width: "15", height: "10", distance_unit: "cm", weight: "500", mass_unit: "g" }],
    async: false,
  });
});

test("bad input: invalid_input before any call", async () => {
  for (const bad of [{ parcels: [] }, { to: { ...shipment.to, country: "USA" } }, { from: { ...shipment.from, zip: "" } }, { parcels: [{ ...shipment.parcels[0], weight: 0 }] }])
    expect((await failure(execute({ ...shipment, ...bad } as any, ctx(fake.url)), contract, FAKE_TOKEN)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a 400 from Shippo: invalid_input with the field's message", async () => {
  fake.script({ path: "/shipments", status: 400, body: { address_to: ["Invalid zip code."] } });
  expect(await failure(execute(shipment, ctx(fake.url)), contract, FAKE_TOKEN)).toMatchObject({ code: "invalid_input", message: "address_to: Invalid zip code." });
});

test("a shipment Shippo answers with status ERROR: invalid_input with its messages", async () => {
  fake.script({ path: "/shipments", status: 201, body: { object_id: "a".repeat(32), status: "ERROR", rates: [], messages: [{ text: "Parcel too heavy." }] } });
  expect(await failure(execute(shipment, ctx(fake.url)), contract, FAKE_TOKEN)).toMatchObject({ code: "invalid_input", message: "Parcel too heavy." });
});

test("a timeout on a quote is retryable: it buys nothing", () => {
  expect(contract.retryable).toContain("timeout");
  expect(contract.effects).toEqual(["shippo.read"]);
});
