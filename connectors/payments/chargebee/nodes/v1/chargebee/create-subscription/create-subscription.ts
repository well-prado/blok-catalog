// chargebee/create-subscription@1: Subscribes a customer to item prices; it may charge them right away. A retry
// answers the same subscription.
import { call, type Ctx, subscriptionOf, itemsForm } from "../lib/client.ts";

type Input = {
  customerId: string;
  items: { priceId: string; quantity?: number }[];
  id?: string;
  trialEnd?: number;
  coupons?: string[];
  autoCollection?: boolean;
};
type Output = {
  subscription: { id: string; customerId: string; status: string; currency: string; items: { priceId: string; quantity: number }[]; nextBillingAt: number | null; currentTermEnd: number | null; cancelledAt: number | null };
  invoiceId: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/customers/${encodeURIComponent(input.customerId)}/subscription_for_items`, {
    form: {
      ...itemsForm(input.items), id: input.id, trial_end: input.trialEnd, auto_collection: input.autoCollection === undefined ? undefined : input.autoCollection ? "on" : "off",
      ...Object.fromEntries((input.coupons ?? []).map((c, k) => [`coupon_ids[${k}]`, c])),
    },
  });
  return { subscription: subscriptionOf(data.subscription), invoiceId: data.invoice?.id ?? null };
}
