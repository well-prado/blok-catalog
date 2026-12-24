// magento/ship-order@1: Ships an order, whole or some items, with its tracking code.
// Adobe Commerce (Magento) takes no idempotency key, so a step that has started before does nothing and answers maybe_shipped.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  orderId: string;
  tracking?: { carrier: string; title: string; number: string };
  items?: { itemId: string; quantity: number }[];
  notify?: boolean;
};
type Output = { status: "shipped" | "maybe_shipped"; shipmentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_shipped" };
  const { data } = await call(ctx, "POST", `/order/${encodeURIComponent(input.orderId)}/ship`, {
    json: {
      items: input.items?.map((x) => ({ order_item_id: Number(x.itemId), qty: x.quantity })), notify: input.notify ?? false,
      tracks: input.tracking ? [{ carrier_code: input.tracking.carrier, title: input.tracking.title, track_number: input.tracking.number }] : undefined,
    },
    write: true,
  });
  return { status: "shipped", shipmentId: String(data) };
}
