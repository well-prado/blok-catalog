// stripe/cancel-subscription@1: Ends a subscription, now or when the paid period does, or takes back an end that
// has not come.
import { post, call, type Ctx } from "../lib/client.ts";

type Input = {
  subscriptionId: string;
  when: "now" | "period_end" | "never";
  refundUnused?: boolean;
  invoiceNow?: boolean;
};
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
  const path = `/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}`;
  if (input.when === "now") return subscriptionOf(await call(ctx, "DELETE", path, { prorate: input.refundUnused, invoice_now: input.invoiceNow }));
  return subscriptionOf(await post(ctx, path, { cancel_at_period_end: input.when === "period_end" }));
}
