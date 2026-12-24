// woocommerce/update-order@1: Moves an order to another status, or writes its meta data. Repeating it writes the
// same values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = { orderId: number; status?: string; meta?: Record<string, unknown> };
type Output = { id: number; orderStatus: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/wp-json/wc/v3/orders/${input.orderId}`, {
    json: { status: input.status, meta_data: input.meta && Object.entries(input.meta).map(([key, value]) => ({ key, value })) },
  });
  return { id: data.id, orderStatus: data.status };
}
