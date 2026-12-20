// melhorenvio/buy-label@1: buys a shipping label on Melhor Envio. IT SPENDS THE ACCOUNT'S BALANCE.
// Four calls: put the shipment in the cart (POST /api/v2/me/cart), pay it from the balance
// (POST /api/v2/me/shipment/checkout), generate the label (POST /api/v2/me/shipment/generate) and get its print URL
// (POST /api/v2/me/shipment/print). Melhor Envio takes no idempotency key, so:
// - a step that has started before (ctx.stepStarts > 1) buys nothing and answers maybe_bought with its tag;
// - the order carries the tag ctx.stepKey (or the input's reference), to find it in the panel or the API;
// - once checkout may have charged (no answer, a 5xx), the node answers maybe_bought with the orderId instead of an
//   error, so the order id is never lost: reconcile it with melhorenvio/track@1 before buying again;
// - once paid, a failed generate or print answers status paid (or generated without labelUrl), never an error.
import { type Box, checkBox, checkCep, type Ctx, fail, meBox, melhorEnvio, raise, reais, toCents } from "../lib/client.ts";

type Party = {
  name: string;
  phone?: string;
  email?: string;
  document?: string;
  companyDocument?: string;
  stateRegister?: string;
  address: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  stateAbbr: string;
  postalCode: string;
  note?: string;
};
type Input = {
  serviceId: number;
  agencyId?: number;
  from: Party;
  to: Party;
  volumes: Box[];
  products?: { name: string; quantity: number; unitaryValueCents: number }[];
  insuranceValueCents?: number;
  receipt?: boolean;
  ownHand?: boolean;
  nonCommercial?: boolean;
  invoiceKey?: string;
  reference?: string;
};
type Output = {
  status: "generated" | "paid" | "maybe_bought";
  tag?: string;
  orderId?: string;
  protocol?: string;
  purchaseId?: string;
  priceCents?: number;
  currency?: string;
  labelUrl?: string;
};

function party(name: string, p: Party) {
  for (const k of ["name", "address", "number", "district", "city"] as const)
    if (typeof p?.[k] !== "string" || !p[k].trim()) throw fail("invalid_input", `${name}.${k} is empty`);
  if (!/^[A-Z]{2}$/.test(p.stateAbbr ?? "")) throw fail("invalid_input", `${name}.stateAbbr must be a state's two letters (SP)`);
  return {
    name: p.name,
    phone: p.phone,
    email: p.email,
    document: p.document?.replace(/\D/g, ""),
    company_document: p.companyDocument?.replace(/\D/g, ""),
    state_register: p.stateRegister,
    address: p.address,
    complement: p.complement,
    number: p.number,
    district: p.district,
    city: p.city,
    state_abbr: p.stateAbbr,
    country_id: "BR",
    postal_code: checkCep(`${name}.postalCode`, p.postalCode),
    note: p.note,
  };
}

function cart(input: Input, tag: string | undefined) {
  if (!Number.isInteger(input.serviceId) || input.serviceId <= 0) throw fail("invalid_input", "serviceId must be a Melhor Envio service id");
  if (!input.volumes?.length) throw fail("invalid_input", "give at least one volume");
  input.volumes.forEach((v, i) => checkBox(`volumes[${i}]`, v));
  if (!input.nonCommercial && !input.invoiceKey) throw fail("invalid_input", "a commercial shipment needs invoiceKey (the NF-e key); else set nonCommercial");
  return {
    service: input.serviceId,
    agency: input.agencyId,
    from: party("from", input.from),
    to: party("to", input.to),
    products: input.products?.map((p) => ({ name: p.name, quantity: p.quantity, unitary_value: reais(p.unitaryValueCents) })),
    volumes: input.volumes.map(meBox),
    options: {
      insurance_value: reais(input.insuranceValueCents ?? 0),
      receipt: input.receipt ?? false,
      own_hand: input.ownHand ?? false,
      reverse: false,
      non_commercial: input.nonCommercial ?? false,
      invoice: input.invoiceKey ? { key: input.invoiceKey } : undefined,
      platform: "BLOK",
      tags: tag ? [{ tag, url: null }] : undefined,
    },
  };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = melhorEnvio(ctx);
  const tag = input.reference ?? ctx.stepKey ?? undefined;
  const body = cart(input, tag);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_bought", tag };

  // 1. The cart: nothing is paid yet; a failure here costs nothing.
  const added = await api.call("POST", "/api/v2/me/cart", body);
  if (added.kind !== "ok" || !added.body?.id) raise(added, "invalid_input", "; nothing was paid");
  const orderId = String(added.body.id);
  const out: Output = { status: "paid", tag, orderId, protocol: added.body.protocol ? String(added.body.protocol) : undefined, currency: "BRL" };
  const price = toCents(added.body.price);
  if (price !== undefined) out.priceCents = price;

  // 2. Checkout: this spends the balance.
  const paid = await api.call("POST", "/api/v2/me/shipment/checkout", { orders: [orderId] });
  if (paid.kind === "lost") return { ...out, status: "maybe_bought" };
  if (paid.kind !== "ok") raise(paid, "provider_rejected", `; order ${orderId} stays in the cart, unpaid`);
  const purchase = paid.body?.purchase;
  if (purchase?.id) out.purchaseId = String(purchase.id);
  const total = toCents(purchase?.total);
  if (total !== undefined) out.priceCents = total;

  // 3. Generate the label, 4. its print URL. Paid already: a failure here is an answer, not an error.
  const generated = await api.call("POST", "/api/v2/me/shipment/generate", { orders: [orderId] });
  if (generated.kind !== "ok" || generated.body?.[orderId]?.status !== true) return out;
  out.status = "generated";
  const printed = await api.call("POST", "/api/v2/me/shipment/print", { mode: "private", orders: [orderId] });
  if (printed.kind === "ok" && typeof printed.body?.url === "string") out.labelUrl = printed.body.url;
  return out;
}

