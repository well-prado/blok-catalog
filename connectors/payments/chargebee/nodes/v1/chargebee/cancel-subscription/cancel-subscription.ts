// chargebee/cancel-subscription@1: Cancels a subscription, at the end of its term unless told to do it now.
import { call, type Ctx, subscriptionOf } from "../lib/client.ts";

type Input = { id: string; now?: boolean; reasonCode?: string };
type Output = {
  subscription: { id: string; customerId: string; status: string; currency: string; items: { priceId: string; quantity: number }[]; nextBillingAt: number | null; currentTermEnd: number | null; cancelledAt: number | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/subscriptions/${encodeURIComponent(input.id)}/cancel_for_items`, {
    form: { cancel_option: input.now ? "immediately" : "end_of_term", cancel_reason_code: input.reasonCode },
  });
  return { subscription: subscriptionOf(data.subscription) };
}
