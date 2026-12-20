// shippo/quote@1: rates of every carrier on the Shippo account for one shipment (POST /shipments, async false):
// each rate normalized to {rateId, carrier, service, priceCents, currency, deliveryDays}. It creates a Shippo shipment
// object, which costs nothing and can be made again: nothing is bought, so it is treated as a read.
import { type Ctx, fail, raise, shippo, toRate } from "../lib/client.ts";

type Address = { name: string; company?: string; street1: string; street2?: string; city: string; state?: string; zip: string; country: string; phone?: string; email?: string };
type Parcel = { length: number; width: number; height: number; distanceUnit: "cm" | "in"; weight: number; massUnit: "g" | "kg" | "oz" | "lb" };
type Input = { from: Address; to: Address; parcels: Parcel[]; carrierAccounts?: string[] };
type Output = { shipmentId: string; quotes: ReturnType<typeof toRate>[]; messages: string[] };

function address(name: string, a: Address) {
  for (const k of ["name", "street1", "city", "zip"] as const) if (typeof a?.[k] !== "string" || !a[k].trim()) throw fail("invalid_input", `${name}.${k} is empty`);
  if (!/^[A-Z]{2}$/.test(a.country ?? "")) throw fail("invalid_input", `${name}.country must be an ISO 3166 two-letter code (US)`);
  return { name: a.name, company: a.company, street1: a.street1, street2: a.street2, city: a.city, state: a.state, zip: a.zip, country: a.country, phone: a.phone, email: a.email };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = shippo(ctx);
  if (!input.parcels?.length) throw fail("invalid_input", "give at least one parcel");
  const parcels = input.parcels.map((p, i) => {
    for (const k of ["length", "width", "height", "weight"] as const) if (typeof p[k] !== "number" || !(p[k] > 0)) throw fail("invalid_input", `parcels[${i}].${k} must be positive`);
    return { length: String(p.length), width: String(p.width), height: String(p.height), distance_unit: p.distanceUnit, weight: String(p.weight), mass_unit: p.massUnit };
  });
  const body = { address_from: address("from", input.from), address_to: address("to", input.to), parcels, carrier_accounts: input.carrierAccounts, async: false };

  const res = await api.call("POST", "/shipments", body);
  if (res.kind !== "ok" || !res.body?.object_id) raise(res);
  const s = res.body;
  if (s.status === "ERROR") throw fail("invalid_input", (s.messages ?? []).map((m: any) => m?.text).filter(Boolean).join("; ") || "Shippo could not rate this shipment");
  return {
    shipmentId: String(s.object_id),
    quotes: (Array.isArray(s.rates) ? s.rates : []).map(toRate),
    messages: (Array.isArray(s.messages) ? s.messages : []).map((m: any) => [m?.source, m?.text].filter(Boolean).join(": ")),
  };
}
