// A fake Melhor Envio API v2 (calculate, cart, checkout, generate, print, tracking) on the shared fake-http kit, for
// this connector's tests. Run alone: bun fake/server.ts   (prints its URL and token: bind them as the melhorenvio
// connection's apiBase and token, with any userAgent)
// Answers follow Melhor Envio's documented shapes: calculate answers a list of services (price as a decimal string,
// or error), cart answers the order, checkout {purchase}, generate {<orderId>: {status, message}}, print {url},
// tracking {<orderId>: {...}}; 401 {message: "Unauthenticated."}, 422 {message, errors: {field: [..]}}, and a
// missing User-Agent is refused. `balanceCents` is the account's balance: checkout spends it, or answers 422.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-melhorenvio-oauth-token";
export const ORDER_PRICE = "23.48";

const unprocessable = (message: string, errors?: Record<string, string[]>) => Response.json({ message, errors }, { status: 422 });

export const SERVICES = [
  { id: 1, name: "PAC", price: "23.48", custom_price: "23.48", discount: "6.52", currency: "R$", delivery_time: 7, delivery_range: { min: 6, max: 7 }, company: { id: 1, name: "Correios" } },
  { id: 2, name: "SEDEX", price: "41.9", custom_price: "41.90", discount: "10.10", currency: "R$", delivery_time: 2, delivery_range: { min: 1, max: 2 }, company: { id: 1, name: "Correios" } },
  { id: 3, name: ".Package", error: "Transportadora não atende este trecho.", company: { id: 2, name: "Jadlog" } },
];

export function startFakeMelhorEnvio(opts: { balanceCents?: number } = {}) {
  const state = { balanceCents: opts.balanceCents ?? 10_000, orders: new Map<string, any>(), n: 1 };
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return Response.json({ message: "Unauthenticated." }, { status: 401 });
    if (!req.headers.get("user-agent")?.includes("@")) return Response.json({ message: "User-Agent required: App name (email)" }, { status: 403 });
    const b = req.body ?? {};
    switch (`${req.method} ${req.path}`) {
      case "POST /api/v2/me/shipment/calculate": {
        if (!/^\d{8}$/.test(b.from?.postal_code ?? "") || !/^\d{8}$/.test(b.to?.postal_code ?? ""))
          return unprocessable("The given data was invalid.", { "to.postal_code": ["O campo to.postal code deve ter 8 caracteres."] });
        const only = typeof b.services === "string" ? b.services.split(",").map(Number) : null;
        const list = only ? SERVICES.filter((s) => only.includes(s.id)) : SERVICES;
        return Response.json(only?.length === 1 ? list[0] : list); // one service asked: one object, as Melhor Envio answers
      }
      case "POST /api/v2/me/cart": {
        if (!b.service || !b.volumes?.length) return unprocessable("The given data was invalid.", { service: ["O campo service é obrigatório."] });
        const id = `9a2b7c1e-1f3d-4c5b-9e8a-${String(state.n).padStart(12, "0")}`;
        const order = { id, protocol: `ORD-2026120${state.n++}`, service_id: b.service, price: ORDER_PRICE, status: "pending", tags: b.options?.tags ?? [], tracking: null };
        state.orders.set(id, order);
        return Response.json(order, { status: 201 });
      }
      case "POST /api/v2/me/shipment/checkout": {
        const orders = (b.orders ?? []).map((id: string) => state.orders.get(id));
        if (!orders.length || orders.some((o: any) => !o)) return unprocessable("Pedido não encontrado no carrinho.");
        const total = orders.length * 2348;
        if (total > state.balanceCents) return unprocessable("Saldo insuficiente para efetuar a compra.");
        state.balanceCents -= total;
        for (const o of orders) Object.assign(o, { status: "released", paid_at: "2026-12-20 12:00:00" });
        return Response.json({ purchase: { id: "pur_fake_1", protocol: "PUR-202612201", total: total / 100, discount: 0, status: "paid", orders } });
      }
      case "POST /api/v2/me/shipment/generate": {
        const out: Record<string, unknown> = {};
        for (const id of b.orders ?? []) {
          const o = state.orders.get(id);
          if (o?.status !== "released") out[id] = { status: false, message: "Envio não pago" };
          else {
            Object.assign(o, { generated_at: "2026-12-20 12:01:00", tracking: "AA123456789BR" });
            out[id] = { status: true, message: "Envio gerado com sucesso" };
          }
        }
        return Response.json(out);
      }
      case "POST /api/v2/me/shipment/print":
        return Response.json({ url: `https://melhorenvio.com.br/imprimir/${b.orders?.[0]}` });
      case "POST /api/v2/me/shipment/tracking": {
        const out: Record<string, unknown> = {};
        for (const id of b.orders ?? []) {
          const o = state.orders.get(id);
          if (o) out[id] = { id, protocol: o.protocol, status: o.status, tracking: o.tracking, melhorenvio_tracking: o.tracking ? `ME${o.tracking}` : null, created_at: "2026-12-20 11:59:00", paid_at: o.paid_at ?? null, generated_at: o.generated_at ?? null, posted_at: null, delivered_at: null, canceled_at: null, expired_at: null };
        }
        return Response.json(out);
      }
    }
    return Response.json({ message: "Not Found" }, { status: 404 });
  });
  return Object.assign(fake, { state });
}

if (import.meta.main) {
  const fake = startFakeMelhorEnvio();
  console.log(`fake Melhor Envio on ${fake.url}  (token: ${FAKE_TOKEN}; any userAgent with an email)`);
}
