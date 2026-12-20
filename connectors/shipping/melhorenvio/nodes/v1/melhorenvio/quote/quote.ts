// melhorenvio/quote@1: freight quotes for one package or a list of products, between two CEPs
// (POST /api/v2/me/shipment/calculate). Every service comes back normalized: price in integer cents, delivery days,
// and the carrier's reason when the service cannot take this shipment. A read: nothing is bought.
import { type Box, checkBox, checkCep, type Ctx, fail, meBox, melhorEnvio, raise, reais, toCents } from "../lib/client.ts";

type Product = Box & { id?: string; quantity?: number; insuranceValueCents?: number };
type Input = {
  from: { postalCode: string };
  to: { postalCode: string };
  package?: Box;
  products?: Product[];
  insuranceValueCents?: number;
  receipt?: boolean;
  ownHand?: boolean;
  services?: number[];
};
type Quote = { serviceId: number; carrier: string; service: string; priceCents?: number; currency: string; deliveryDays?: number; error?: string };
type Output = { quotes: Quote[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = melhorEnvio(ctx);
  const from = checkCep("from.postalCode", input.from?.postalCode);
  const to = checkCep("to.postalCode", input.to?.postalCode);
  if (!!input.package === !!input.products?.length) throw fail("invalid_input", "give either package or products");
  if (input.package) checkBox("package", input.package);
  input.products?.forEach((p, i) => checkBox(`products[${i}]`, p));

  const body = {
    from: { postal_code: from },
    to: { postal_code: to },
    package: input.package ? meBox(input.package) : undefined,
    products: input.products?.map((p, i) => ({
      id: p.id ?? String(i + 1),
      ...meBox(p),
      insurance_value: reais(p.insuranceValueCents ?? 0),
      quantity: p.quantity ?? 1,
    })),
    options: {
      insurance_value: input.insuranceValueCents === undefined ? undefined : reais(input.insuranceValueCents),
      receipt: input.receipt ?? false,
      own_hand: input.ownHand ?? false,
    },
    services: input.services?.length ? input.services.join(",") : undefined,
  };
  const res = await api.call("POST", "/api/v2/me/shipment/calculate", body);
  if (res.kind !== "ok") raise(res);
  const list = Array.isArray(res.body) ? res.body : res.body && typeof res.body === "object" ? [res.body] : null;
  if (!list) raise({ kind: "ok", status: res.status, body: res.body });
  return { quotes: list.filter((s: any) => s && s.id !== undefined).map(toQuote) };
}

// One service of Melhor Envio's answer: {id, name, price, currency, delivery_time, company: {name}, error?}.
function toQuote(s: any): Quote {
  const q: Quote = {
    serviceId: Number(s.id),
    carrier: String(s.company?.name ?? ""),
    service: String(s.name ?? ""),
    currency: "BRL",
  };
  if (s.error) return { ...q, error: String(s.error) };
  const price = toCents(s.price);
  if (price !== undefined) q.priceCents = price;
  if (Number.isInteger(Number(s.delivery_time)) && s.delivery_time !== null) q.deliveryDays = Number(s.delivery_time);
  return q;
}
