// paddle/create-transaction@1: creates a transaction for catalog prices; the buyer pays at its checkout url.
// Paddle takes no idempotency key. The step key goes into custom_data.blok_step_key, and a step that has started before
// (ctx.stepStarts > 1) lists the newest transactions (the customer's, when given) looking for it:
//   found                                   -> that transaction, outcome "found", nothing sent;
//   the list read to its end without it     -> the first start never made one: create it;
//   the list longer than it reads (200)     -> nothing sent, outcome "maybe_sent".
import { type Ctx, call, cents, fail } from "../lib/client.ts";

type Input = {
  items: { priceId: string; quantity?: number }[];
  customerId?: string;
  addressId?: string;
  discountId?: string;
  currency?: string;
  reference?: string;
  checkoutUrl?: string;
};

const PER_PAGE = 50;
const MAX_PAGES = 4;

function answer(t: any, outcome: "created" | "found") {
  if (typeof t?.id !== "string" || typeof t?.status !== "string") throw fail("upstream_unavailable", "Paddle answered the transaction without an id or status");
  return {
    outcome,
    id: t.id,
    status: t.status,
    checkoutUrl: typeof t.checkout?.url === "string" ? t.checkout.url : null,
    customerId: typeof t.customer_id === "string" ? t.customer_id : null,
    currency: typeof t.currency_code === "string" ? t.currency_code : null,
    totalCents: cents(t.details?.totals?.grand_total ?? t.details?.totals?.total),
  };
}

// The transaction an earlier start of this step made: the transaction, "absent" (read in full), or "unknown".
async function earlier(ctx: Ctx, stepKey: string, customerId?: string) {
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ order_by: "created_at[DESC]", per_page: String(PER_PAGE) });
    if (customerId) q.set("customer_id", customerId);
    if (after) q.set("after", after);
    const r = await call(ctx, "GET", `/transactions?${q}`);
    const data = Array.isArray(r.data) ? r.data : [];
    const mine = data.find((t: any) => t?.custom_data?.blok_step_key === stepKey);
    if (mine) return mine;
    if (!r.meta?.pagination?.has_more) return "absent" as const;
    after = typeof data.at(-1)?.id === "string" ? data.at(-1).id : null;
    if (!after) return "unknown" as const;
  }
  return "unknown" as const;
}

export default async function execute(input: Input, ctx: Ctx) {
  if (input.addressId && !input.customerId) throw fail("invalid_input", "addressId needs customerId");
  if (!ctx.connections?.paddle?.apiKey) throw fail("unauthorized", "the paddle connection has no apiKey field");

  if ((ctx.stepStarts ?? 1) > 1 && ctx.stepKey) {
    const found = await earlier(ctx, ctx.stepKey, input.customerId);
    if (found === "unknown") return { outcome: "maybe_sent" as const, id: null, status: null, checkoutUrl: null, customerId: null, currency: null, totalCents: null };
    if (found !== "absent") return answer(found, "found");
  }

  const body: Record<string, unknown> = { items: input.items.map((i) => ({ price_id: i.priceId, quantity: i.quantity ?? 1 })) };
  if (input.customerId) body.customer_id = input.customerId;
  if (input.addressId) body.address_id = input.addressId;
  if (input.currency) body.currency_code = input.currency.toUpperCase();
  if (input.discountId) body.discount_id = input.discountId;
  if (input.checkoutUrl) body.checkout = { url: input.checkoutUrl };
  const custom: Record<string, string> = {};
  if (input.reference) custom.reference = input.reference;
  if (ctx.stepKey) custom.blok_step_key = ctx.stepKey;
  if (Object.keys(custom).length) body.custom_data = custom;

  const r = await call(ctx, "POST", "/transactions", body);
  return answer(r.data, "created");
}
