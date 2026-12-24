// woocommerce/add-order-note@1: Writes a note on an order, for the shop or emailed to the customer.
// WooCommerce takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { orderId: number; note: string; toCustomer?: boolean };
type Output = { status: "created" | "maybe_created"; noteId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/wp-json/wc/v3/orders/${input.orderId}/notes`, { json: { note: input.note, customer_note: input.toCustomer ?? false }, write: true });
  return { status: "created", noteId: data.id };
}
