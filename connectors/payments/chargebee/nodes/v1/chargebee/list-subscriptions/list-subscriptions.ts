// chargebee/list-subscriptions@1: Lists subscriptions, by customer or status, a page at a time.
import { call, type Ctx, subscriptionOf } from "../lib/client.ts";

type Input = {
  customerId?: string;
  status?: "future" | "in_trial" | "active" | "non_renewing" | "paused" | "cancelled";
  limit?: number;
  cursor?: string;
};
type Output = {
  subscriptions: { id: string; customerId: string; status: string; currency: string; items: { priceId: string; quantity: number }[]; nextBillingAt: number | null; currentTermEnd: number | null; cancelledAt: number | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/subscriptions", {
    query: { "customer_id[is]": input.customerId, "status[is]": input.status, limit: input.limit ?? 20, offset: input.cursor },
  });
  return { subscriptions: data.list.map((x: any) => subscriptionOf(x.subscription)), cursor: data.next_offset ?? null };
}
