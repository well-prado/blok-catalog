// stripe/get-subscription@1: Reads a subscription: its status, what it is for, and when the paid period ends.
import { get, type Ctx } from "../lib/client.ts";

type Input = { subscriptionId: string };
type Output = {
  subscriptionId: string;
  status: string;
  customer: string;
  items: { id: string; price: string; quantity: number }[];
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: number | null;
};

const subscriptionOf = (x: any) => ({
  subscriptionId: x.id, status: x.status, customer: typeof x.customer === "string" ? x.customer : x.customer.id,
  items: x.items.data.map((i: any) => ({ id: i.id, price: i.price.id, quantity: i.quantity ?? 1 })),
  currentPeriodEnd: x.items.data[0]?.current_period_end ?? null, cancelAtPeriodEnd: Boolean(x.cancel_at_period_end), trialEnd: x.trial_end ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return subscriptionOf(await get(ctx, `/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}`));
}
