// unleashed/get-stock@1: Reads a product's stock on hand, over all warehouses.
import { call, type Ctx, stockOf } from "../lib/client.ts";

type Input = { productId: string };
type Output = {
  stock: { productId: string; productCode: string; product: string; warehouseCode: string | null; onHand: number; allocated: number; available: number; onPurchase: number; averageCost: number | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/StockOnHand/${encodeURIComponent(input.productId)}`);
  return { stock: stockOf(data) };
}
