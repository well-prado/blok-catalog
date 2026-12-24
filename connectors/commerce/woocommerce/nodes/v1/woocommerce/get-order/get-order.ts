// woocommerce/get-order@1: Reads an order: who bought, what, and where it goes.
import { call, type Ctx } from "../lib/client.ts";

type Input = { orderId: number };
type Output = {
  id: number;
  number: string;
  orderStatus: string;
  currency: string;
  total: string;
  createdAt: string;
  customerId: number;
  email: string;
  phone: string;
  paymentMethod: string;
  note: string;
  items: { productId: number; name: string; quantity: number; sku: string | null; total: string }[];
  billing: unknown;
  shipping: unknown;
  payUrl: string | null;
};

const orderOf = (x: any) => ({
  id: x.id, number: x.number, orderStatus: x.status, currency: x.currency, total: x.total, createdAt: x.date_created_gmt, customerId: x.customer_id ?? 0,
  email: x.billing?.email ?? "", phone: x.billing?.phone ?? "", paymentMethod: x.payment_method_title ?? "", note: x.customer_note ?? "",
  items: x.line_items.map((l: any) => ({ productId: l.product_id, name: l.name, quantity: l.quantity, sku: l.sku || null, total: l.total })),
  billing: x.billing ?? {}, shipping: x.shipping ?? {}, payUrl: x.needs_payment ? (x.payment_url ?? null) : null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/wp-json/wc/v3/orders/${input.orderId}`);
  return orderOf(data);
}
