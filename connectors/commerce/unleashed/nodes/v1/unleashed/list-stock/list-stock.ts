// unleashed/list-stock@1: Lists the stock on hand of the products, now or on a date.
import { call, type Ctx, stockOf } from "../lib/client.ts";

type Input = {
  warehouseCode?: string;
  productIds?: string[];
  date?: string;
  modifiedSince?: string;
  page?: number;
  limit?: number;
};
type Output = {
  stock: { productId: string; productCode: string; product: string; warehouseCode: string | null; onHand: number; allocated: number; available: number; onPurchase: number; averageCost: number | null }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/StockOnHand/${input.page ?? 1}`, {
    query: { warehouseCode: input.warehouseCode, productId: input.productIds?.join(","), asAtDate: input.date, modifiedSince: input.modifiedSince, pageSize: input.limit ?? 200 },
  });
  return { stock: data.Items.map(stockOf), total: data.Pagination?.NumberOfItems ?? data.Items.length, pages: data.Pagination?.NumberOfPages ?? 1 };
}
