// A fake Shippo API (POST /shipments, GET /rates/{id}, POST /transactions) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and token: bind them as the shippo connection's
// apiBase and apiToken)
// Answers follow Shippo's documented shapes: the shipment {object_id, status, rates: [{object_id, amount, currency,
// provider, servicelevel: {name, token}, estimated_days}], messages}, the transaction {object_id, status: SUCCESS |
// ERROR | QUEUED, tracking_number, tracking_url_provider, label_url, messages}; 401 {detail: "Invalid token."},
// 400 {field: [..]}, 404 {detail: "Not found."}. `charged` counts the labels bought.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "shippo_test_fake_token";
export const ERROR_RATE = "ffffffffffffffffffffffffffffffff"; // the carrier refuses this label

const hex = (n: number) => n.toString(16).padStart(32, "0");

export function startFakeShippo() {
  let n = 1;
  const rates = new Map<string, any>();
  const state = { charged: 0 };
  rates.set(ERROR_RATE, { object_id: ERROR_RATE, amount: "9.99", currency: "USD", provider: "UPS", servicelevel: { name: "Ground", token: "ups_ground" }, estimated_days: 5 });
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `ShippoToken ${FAKE_TOKEN}`) return Response.json({ detail: "Invalid token." }, { status: 401 });
    const b = req.body ?? {};
    if (req.method === "POST" && req.path === "/shipments") {
      if (!b.address_from?.zip || !b.address_to?.zip) return Response.json({ address_to: ["This field is required."] }, { status: 400 });
      if (!b.parcels?.length) return Response.json({ parcels: ["This field is required."] }, { status: 400 });
      const shipment = hex(n++);
      const made = [
        { amount: "5.5", currency: "USD", provider: "USPS", servicelevel: { name: "Ground Advantage", token: "usps_ground_advantage" }, estimated_days: 4 },
        { amount: "28.45", currency: "USD", provider: "USPS", servicelevel: { name: "Priority Mail Express", token: "usps_priority_express" }, estimated_days: 1 },
      ].map((r) => ({ ...r, object_id: hex(1000 + n++), shipment }));
      for (const r of made) rates.set(r.object_id, r);
      return Response.json({ object_id: shipment, status: "SUCCESS", rates: made, messages: [{ source: "FedEx", code: "", text: "FedEx account not connected" }] }, { status: 201 });
    }
    let m = /^\/rates\/([^/]+)$/.exec(req.path);
    if (req.method === "GET" && m) {
      const r = rates.get(m[1]!);
      return r ? Response.json(r) : Response.json({ detail: "Not found." }, { status: 404 });
    }
    if (req.method === "POST" && req.path === "/transactions") {
      const r = rates.get(b.rate);
      if (!b.rate) return Response.json({ rate: ["This field is required."] }, { status: 400 });
      if (!r) return Response.json({ rate: ["Rate not found."] }, { status: 400 });
      const id = hex(5000 + n++);
      if (b.rate === ERROR_RATE)
        return Response.json({ object_id: id, status: "ERROR", rate: b.rate, messages: [{ source: "UPS", code: "", text: "The address is not valid for this service." }] }, { status: 201 });
      state.charged++;
      return Response.json(
        {
          object_id: id,
          status: "SUCCESS",
          object_state: "VALID",
          rate: b.rate,
          metadata: b.metadata ?? "",
          tracking_number: "9205590164917312751089",
          tracking_url_provider: "https://tools.usps.com/go/TrackConfirmAction_input?origTrackNum=9205590164917312751089",
          label_url: `https://deliver.goshippo.com/${id}.pdf`,
          messages: [],
        },
        { status: 201 },
      );
    }
    return Response.json({ detail: "Not found." }, { status: 404 });
  });
  return Object.assign(fake, { state });
}

if (import.meta.main) {
  const fake = startFakeShippo();
  console.log(`fake Shippo on ${fake.url}  (apiToken: ${FAKE_TOKEN})`);
}
