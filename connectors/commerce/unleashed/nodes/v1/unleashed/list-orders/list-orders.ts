// unleashed/list-orders@1: Lists the sales orders, the last changed first.
import { call, type Ctx, orderOf } from "../lib/client.ts";

type Input = {
  status?: string;
  customerCode?: string;
  number?: string;
  from?: string;
  to?: string;
  modifiedSince?: string;
  page?: number;
  limit?: number;
};
type Output = {
  orders: { orderId: string; number: string; orderStatus: string; orderedAt: string | null; requiredAt: string | null; completedAt: string | null; customerCode: string | null; customerName: string | null; warehouseCode: string | null; currency: string | null; subtotal: number | null; tax: number | null; total: number | null }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/SalesOrders/${input.page ?? 1}`, {
    query: { orderStatus: input.status, customerCode: input.customerCode, orderNumber: input.number, startDate: input.from, endDate: input.to, modifiedSince: input.modifiedSince, pageSize: input.limit ?? 200 },
  });
  return { orders: data.Items.map(orderOf), total: data.Pagination?.NumberOfItems ?? data.Items.length, pages: data.Pagination?.NumberOfPages ?? 1 };
}
