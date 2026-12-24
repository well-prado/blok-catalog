// baserow/list-rows@1: Lists a table's rows, a page at a time.
import { call, type Ctx, rows } from "../lib/client.ts";

type Input = {
  tableId: number;
  search?: string;
  filters?: Record<string, unknown>;
  orderBy?: string;
  page?: number;
  size?: number;
};
type Output = { rows: unknown[]; total: number; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", rows(input.tableId), {
    query: { ...input.filters, user_field_names: true, search: input.search, order_by: input.orderBy, page: input.page ?? 1, size: input.size ?? 100 },
  });
  return { rows: data.results, total: data.count, more: Boolean(data.next) };
}
