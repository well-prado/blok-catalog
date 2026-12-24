// woocommerce/create-order@1: Creates an order, paid already or to be paid at payUrl.
// WooCommerce takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  items: { productId: number; variationId?: number; quantity: number }[];
  customerId?: number;
  billing?: { firstName?: string; lastName?: string; company?: string; address1?: string; address2?: string; city?: string; state?: string; postcode?: string; country?: string; email?: string; phone?: string };
  shipping?: { firstName?: string; lastName?: string; company?: string; address1?: string; address2?: string; city?: string; state?: string; postcode?: string; country?: string; email?: string; phone?: string };
  paid?: boolean;
  paymentMethod?: string;
  coupons?: string[];
  note?: string;
  metadata?: Record<string, unknown>;
};
type Output = {
  status: "created" | "maybe_created";
  order: { id: number; number: string; orderStatus: string; currency: string; total: string; createdAt: string; customerId: number; email: string; phone: string; paymentMethod: string; note: string; items: { productId: number; name: string; quantity: number; sku: string | null; total: string }[]; billing: unknown; shipping: unknown; payUrl: string | null } | null;
};

const orderOf = (x: any) => ({
  id: x.id, number: x.number, orderStatus: x.status, currency: x.currency, total: x.total, createdAt: x.date_created_gmt, customerId: x.customer_id ?? 0,
  email: x.billing?.email ?? "", phone: x.billing?.phone ?? "", paymentMethod: x.payment_method_title ?? "", note: x.customer_note ?? "",
  items: x.line_items.map((l: any) => ({ productId: l.product_id, name: l.name, quantity: l.quantity, sku: l.sku || null, total: l.total })),
  billing: x.billing ?? {}, shipping: x.shipping ?? {}, payUrl: x.needs_payment ? (x.payment_url ?? null) : null,
});

const snake = (o: Record<string, unknown> | undefined) =>
  o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/address(\d)/, "address_$1").replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created", order: null };
  const { data } = await call(ctx, "POST", "/wp-json/wc/v3/orders", {
    json: {
      line_items: input.items.map((x) => ({ product_id: x.productId, variation_id: x.variationId, quantity: x.quantity })), customer_id: input.customerId,
      billing: snake(input.billing), shipping: snake(input.shipping), set_paid: input.paid, payment_method: input.paymentMethod, customer_note: input.note,
      coupon_lines: input.coupons?.map((code) => ({ code })), meta_data: input.metadata && Object.entries(input.metadata).map(([key, value]) => ({ key, value })),
    },
    write: true,
  });
  return { status: "created", order: orderOf(data) };
}
