// magento/list-orders@1: Lists orders, the newest first, by status or date, a page at a time.
import { call, type Ctx, orderOf, criteria } from "../lib/client.ts";

type Input = { status?: string; since?: string; email?: string; number?: string; limit?: number; page?: number };
type Output = {
  orders: { id: string; number: string; status: string; state: string; email: string; customer: string; total: number; currency: string; createdAt: string; items: { itemId: string; sku: string; name: string; quantity: number; price: number }[] }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/orders", {
    query: criteria(
      [["status", input.status, "eq"], ["updated_at", input.since, "gteq"], ["customer_email", input.email, "eq"], ["increment_id", input.number, "eq"]],
      { "[sortOrders][0][field]": "entity_id", "[sortOrders][0][direction]": "DESC", "[pageSize]": input.limit ?? 20, "[currentPage]": input.page ?? 1 },
    ),
  });
  return { orders: (data.items ?? []).map(orderOf), total: data.total_count };
}
