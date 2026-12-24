// woocommerce/list-customers@1: Finds the shop's customers by email or name, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email?: string; search?: string; role?: string; page?: number; limit?: number };
type Output = {
  customers: { id: number; email: string; firstName: string; lastName: string; username: string; createdAt: string; paying: boolean; billing: unknown }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/wp-json/wc/v3/customers", { query: { email: input.email, search: input.search, role: input.role, page: input.page ?? 1, per_page: input.limit ?? 20 } });
  const customers = data.map((c: any) => ({
    id: c.id, email: c.email, firstName: c.first_name ?? "", lastName: c.last_name ?? "", username: c.username ?? "", createdAt: c.date_created_gmt ?? "", paying: Boolean(c.is_paying_customer),
    billing: c.billing ?? {},
  }));
  return { customers, total: Number(headers.get("x-wp-total") ?? data.length), pages: Number(headers.get("x-wp-totalpages") ?? 1) };
}
