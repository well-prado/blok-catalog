// shippo/buy-label@1 against the fake Shippo: it charges the account, so every way a purchase can stop half way has a test.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { ERROR_RATE, FAKE_TOKEN, startFakeShippo } from "../fake/server";
import contract from "../nodes/v1/shippo/buy-label/buy-label.contract.json";
import execute from "../nodes/v1/shippo/buy-label/buy-label";
import quote from "../nodes/v1/shippo/quote/quote";
import { failure, fits } from "./contract";
import { ctx, shipment } from "./helpers";

const fake = startFakeShippo();
afterAll(() => fake.stop());
let rateId = "";
beforeEach(async () => {
  rateId = (await quote(shipment, ctx(fake.url))).quotes[0]!.rateId;
  fake.reset();
  fake.state.charged = 0;
});

test("reads the rate, then buys it once: bought, with tracking, label and price in cents", async () => {
  const c = ctx(fake.url);
  const out = await execute({ rateId }, c);
  expect(out).toEqual({
    status: "bought",
    rateId,
    metadata: c.stepKey,
    transactionId: expect.stringMatching(/^[0-9a-f]{32}$/),
    trackingNumber: "9205590164917312751089",
    trackingUrl: "https://tools.usps.com/go/TrackConfirmAction_input?origTrackNum=9205590164917312751089",
    labelUrl: expect.stringMatching(/^https:\/\/deliver\.goshippo\.com\/.+\.pdf$/),
    priceCents: 550,
    currency: "USD",
  });
  fits(out, contract.output);
  expect(fake.requests.map((r) => `${r.method} ${r.path}`)).toEqual([`GET /rates/${rateId}`, "POST /transactions"]);
  expect(fake.requests[1]!.headers.get("authorization")).toBe(`ShippoToken ${FAKE_TOKEN}`);
  expect(fake.requests[1]!.body).toEqual({ rate: rateId, label_file_type: "PDF", async: false, metadata: c.stepKey });
  expect(fake.state.charged).toBe(1);
});

test("a step that started before buys nothing and answers maybe_bought", async () => {
  const c = ctx(fake.url, { stepStarts: 2, attempt: 2 });
  const out = await execute({ rateId }, c);
  expect(out).toEqual({ status: "maybe_bought", rateId, metadata: c.stepKey });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("reference and labelFileType are sent", async () => {
  await execute({ rateId, reference: "order-1042", labelFileType: "ZPLII" }, ctx(fake.url));
  expect(fake.requests[1]!.body).toMatchObject({ label_file_type: "ZPLII", metadata: "order-1042" });
});

test("the purchase gets no answer: maybe_bought with the price, not an error", async () => {
  fake.script({ path: "/transactions", drop: true });
  const out = await execute({ rateId }, ctx(fake.url));
  expect(out).toMatchObject({ status: "maybe_bought", rateId, priceCents: 550, currency: "USD" });
  fits(out, contract.output);
});

test("the purchase answers 5xx: maybe_bought", async () => {
  fake.script({ path: "/transactions", status: 502 });
  expect((await execute({ rateId }, ctx(fake.url))).status).toBe("maybe_bought");
});

test("Shippo still making the label (QUEUED): queued with the transaction id", async () => {
  fake.script({ path: "/transactions", status: 201, body: { object_id: "b".repeat(32), status: "QUEUED", messages: [] } });
  expect(await execute({ rateId }, ctx(fake.url))).toMatchObject({ status: "queued", transactionId: "b".repeat(32) });
});

test("the carrier refuses the label (status ERROR): provider_rejected in its words", async () => {
  const e = await failure(execute({ rateId: ERROR_RATE }, ctx(fake.url)), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "provider_rejected", message: "UPS: The address is not valid for this service." });
});

test("a rate id that is not Shippo's: invalid_input before any call", async () => {
  expect((await failure(execute({ rateId: "rate_1" }, ctx(fake.url)), contract, FAKE_TOKEN)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("an unknown rate: not_found, nothing bought", async () => {
  const e = await failure(execute({ rateId: "0".repeat(32) }, ctx(fake.url)), contract, FAKE_TOKEN);
  expect(e.code).toBe("not_found");
  expect(e.message).toContain("nothing was bought");
  expect(fake.requestsTo("/transactions")).toHaveLength(0);
});

test("402 on the purchase (billing): quota_exceeded, nothing bought", async () => {
  fake.script({ path: "/transactions", status: 402, body: { detail: "Add a payment method to buy labels." } });
  expect((await failure(execute({ rateId }, ctx(fake.url)), contract, FAKE_TOKEN)).code).toBe("quota_exceeded");
});
