// woocommerce/list-orders@1: Lists orders, newest first, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { status?: string; after?: string; search?: string; page?: number; limit?: number };
type Output = {
  orders: { id: number; number: string; orderStatus: string; currency: string; total: string; createdAt: string; email: string; items: { name: string; quantity: number; sku: string | null; total: string }[] }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/wp-json/wc/v3/orders", {
    query: { status: input.status, after: input.after, search: input.search, page: input.page ?? 1, per_page: input.limit ?? 20 },
  });
  const orders = data.map((x: any) => ({
    id: x.id, number: x.number, orderStatus: x.status, currency: x.currency, total: x.total,
    createdAt: x.date_created_gmt, email: x.billing?.email ?? "",
    items: x.line_items.map((l: any) => ({ name: l.name, quantity: l.quantity, sku: l.sku || null, total: l.total })),
  }));
  return { orders, total: Number(headers.get("x-wp-total") ?? orders.length), pages: Number(headers.get("x-wp-totalpages") ?? 1) };
}
