// melhorenvio/track@1: the state of Melhor Envio orders (POST /api/v2/me/shipment/tracking): status, the carrier's
// tracking code and the dates it moved through. A read.
import { type Ctx, fail, melhorEnvio, raise } from "../lib/client.ts";

type Input = { orderIds: string[] };
type Shipment = {
  orderId: string;
  status: string;
  protocol?: string;
  tracking?: string;
  melhorenvioTracking?: string;
  createdAt?: string;
  paidAt?: string;
  generatedAt?: string;
  postedAt?: string;
  deliveredAt?: string;
  canceledAt?: string;
  expiredAt?: string;
};
type Output = { shipments: Shipment[]; notFound: string[] };

const DATES = [
  ["createdAt", "created_at"],
  ["paidAt", "paid_at"],
  ["generatedAt", "generated_at"],
  ["postedAt", "posted_at"],
  ["deliveredAt", "delivered_at"],
  ["canceledAt", "canceled_at"],
  ["expiredAt", "expired_at"],
] as const;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = melhorEnvio(ctx);
  const ids = input.orderIds ?? [];
  if (!ids.length || ids.length > 100) throw fail("invalid_input", "orderIds must hold 1 to 100 order ids");
  if (!ids.every((id) => typeof id === "string" && /^[A-Za-z0-9-]+$/.test(id))) throw fail("invalid_input", "an order id holds only letters, digits and dashes");

  const res = await api.call("POST", "/api/v2/me/shipment/tracking", { orders: ids });
  if (res.kind !== "ok") raise(res);
  const byId = res.body && typeof res.body === "object" && !Array.isArray(res.body) ? res.body : {};
  const shipments: Shipment[] = [];
  const notFound: string[] = [];
  for (const id of ids) {
    const o = byId[id];
    if (!o || typeof o !== "object") {
      notFound.push(id);
      continue;
    }
    const s: Shipment = { orderId: id, status: String(o.status ?? "unknown") };
    if (o.protocol) s.protocol = String(o.protocol);
    if (o.tracking) s.tracking = String(o.tracking);
    if (o.melhorenvio_tracking) s.melhorenvioTracking = String(o.melhorenvio_tracking);
    for (const [k, from] of DATES) if (o[from]) s[k] = String(o[from]);
    shipments.push(s);
  }
  return { shipments, notFound };
}
