// stripe/create-subscription@1: Subscribes a customer to one or more prices.
import { post, type Ctx } from "../lib/client.ts";

type Input = {
  customer: string;
  items: { price: string; quantity?: number }[];
  trialDays?: number;
  paymentMethod?: string;
  paymentBehavior?: "allow_incomplete" | "default_incomplete" | "error_if_incomplete";
  sendInvoiceDays?: number;
  metadata?: Record<string, unknown>;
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
  return subscriptionOf(await post(ctx, "/v1/subscriptions", {
    customer: input.customer, items: input.items, trial_period_days: input.trialDays, default_payment_method: input.paymentMethod, payment_behavior: input.paymentBehavior,
    collection_method: input.sendInvoiceDays && "send_invoice", days_until_due: input.sendInvoiceDays, metadata: input.metadata,
  }));
}
