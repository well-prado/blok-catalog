// unleashed/get-order@1: Reads a sales order with its lines.
import { call, type Ctx, orderOf } from "../lib/client.ts";

type Input = { orderId: string };
type Output = {
  order: { orderId: string; number: string; orderStatus: string; orderedAt: string | null; requiredAt: string | null; completedAt: string | null; customerCode: string | null; customerName: string | null; warehouseCode: string | null; currency: string | null; subtotal: number | null; tax: number | null; total: number | null; lines: { line: number; productCode: string | null; product: string | null; quantity: number; unitPrice: number | null; total: number | null }[] };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/SalesOrders/${encodeURIComponent(input.orderId)}`);
  const lines = (data.SalesOrderLines ?? []).map((x: any) => ({
    line: x.LineNumber, productCode: x.Product?.ProductCode ?? null, product: x.Product?.ProductDescription ?? null, quantity: x.OrderQuantity, unitPrice: x.UnitPrice ?? null, total: x.LineTotal ?? null,
  }));
  return { order: { ...orderOf(data), lines } };
}
