// mercadopago/create-preference@1: a Checkout Pro preference (POST /checkout/preferences). The buyer pays on initPoint;
// the preference itself charges nothing, so a second one made by a retry is never paid twice.
import { fail, idempotencyKey, mercadopago, toAmount, type Ctx } from "../lib/client";

type Item = { title: string; quantity: number; unitPriceCents: number; id?: string; description?: string; pictureUrl?: string; categoryId?: string };
type Input = {
  items: Item[];
  payer?: { email?: string; firstName?: string; lastName?: string };
  backUrls?: { success?: string; failure?: string; pending?: string };
  autoReturn?: "approved" | "all";
  notificationUrl?: string;
  externalReference?: string;
  statementDescriptor?: string;
  expiresAt?: string;
};

export function preferenceBody(input: Input) {
  if (!Array.isArray(input?.items) || !input.items.length) throw fail("invalid_input", "items must hold at least one item");
  const items = input.items.map((it, i) => {
    if (!it?.title) throw fail("invalid_input", `items[${i}].title is required`);
    if (!Number.isSafeInteger(it.quantity) || it.quantity < 1) throw fail("invalid_input", `items[${i}].quantity must be a positive whole number`);
    return {
      title: it.title,
      quantity: it.quantity,
      unit_price: toAmount(it.unitPriceCents, `items[${i}].unitPriceCents`),
      currency_id: "BRL",
      ...(it.id && { id: it.id }),
      ...(it.description && { description: it.description }),
      ...(it.pictureUrl && { picture_url: it.pictureUrl }),
      ...(it.categoryId && { category_id: it.categoryId }),
    };
  });
  if (input.autoReturn && !input.backUrls?.success) throw fail("invalid_input", "autoReturn needs backUrls.success");
  const p = input.payer;
  return {
    items,
    ...(p && { payer: { ...(p.email && { email: p.email }), ...(p.firstName && { name: p.firstName }), ...(p.lastName && { surname: p.lastName }) } }),
    ...(input.backUrls && { back_urls: input.backUrls }),
    ...(input.autoReturn && { auto_return: input.autoReturn }),
    ...(input.notificationUrl && { notification_url: input.notificationUrl }),
    ...(input.externalReference && { external_reference: input.externalReference }),
    ...(input.statementDescriptor && { statement_descriptor: input.statementDescriptor }),
    ...(input.expiresAt && { expires: true, expiration_date_to: input.expiresAt }),
  };
}

export default async function execute(input: Input, ctx: Ctx) {
  const body = preferenceBody(input);
  const r = await mercadopago(ctx).call("POST", "/checkout/preferences", body, idempotencyKey(ctx));
  if (r?.id == null || typeof r.init_point !== "string") throw fail("timeout", "Mercado Pago answered without a preference; it may have acted: a retry with the same step key answers what it made");
  return {
    id: String(r.id),
    initPoint: r.init_point,
    sandboxInitPoint: typeof r.sandbox_init_point === "string" ? r.sandbox_init_point : null,
    externalReference: typeof r.external_reference === "string" && r.external_reference ? r.external_reference : null,
  };
}
