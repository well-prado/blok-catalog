// melhorenvio/track@1 against the fake Melhor Envio.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeMelhorEnvio } from "../fake/server";
import buy from "../nodes/v1/melhorenvio/buy-label/buy-label";
import contract from "../nodes/v1/melhorenvio/track/track.contract.json";
import execute from "../nodes/v1/melhorenvio/track/track";
import { failure, fits } from "./contract";
import { box, ctxFor, party } from "./helpers";

const fake = startFakeMelhorEnvio();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);

test("tracks a bought order and lists the unknown ones apart", async () => {
  const bought = await buy({ serviceId: 1, from: party("01001000", "Loja"), to: party("20040020", "Ana"), volumes: [box], nonCommercial: true }, ctx());
  fake.reset();
  const out = await execute({ orderIds: [bought.orderId!, "unknown-order"] }, ctx());
  expect(out).toEqual({
    shipments: [
      {
        orderId: bought.orderId!,
        status: "released",
        protocol: "ORD-20261201",
        tracking: "AA123456789BR",
        melhorenvioTracking: "MEAA123456789BR",
        createdAt: "2026-12-20 11:59:00",
        paidAt: "2026-12-20 12:00:00",
        generatedAt: "2026-12-20 12:01:00",
      },
    ],
    notFound: ["unknown-order"],
  });
  fits(out, contract.output);
  expect(fake.requests[0]).toMatchObject({ method: "POST", path: "/api/v2/me/shipment/tracking", body: { orders: [bought.orderId, "unknown-order"] } });
});

test("no order id: invalid_input before any call", async () => {
  expect((await failure(execute({ orderIds: [] }, ctx()), contract, FAKE_TOKEN)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});
