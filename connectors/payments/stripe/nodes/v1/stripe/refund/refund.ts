// stripe/refund@1: refunds a PaymentIntent or a charge, amount in minor units (the whole rest when absent). ctx.stepKey
// is the Idempotency-Key (lib/client.ts): a retried or replayed step gets the same refund back, never a second one.
import { type Ctx, post } from "../lib/client";

type Input = {
  paymentIntent?: string;
  charge?: string;
  amount?: number;
  reason?: "duplicate" | "fraudulent" | "requested_by_customer";
  metadata?: Record<string, string>;
};

export default async function execute(input: Input, ctx: Ctx) {
  const r = await post(ctx, "/v1/refunds", {
    payment_intent: input.paymentIntent,
    charge: input.charge,
    amount: input.amount,
    reason: input.reason,
    metadata: input.metadata,
  });
  return {
    refundId: String(r.id),
    status: String(r.status),
    amount: r.amount,
    currency: String(r.currency),
    paymentIntent: r.payment_intent ?? null,
    charge: r.charge ?? null,
  };
}
