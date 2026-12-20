// stripe/refund@1: refunds a PaymentIntent or a charge, amount in minor units (the whole rest when absent); implements
// payment/refund@1. ctx.stepKey is the Idempotency-Key (lib/client.ts): a retried or replayed step gets the same refund
// back, never a second one.
import { type Ctx, fail, post } from "../lib/client";

type Input = {
  paymentIntent?: string;
  charge?: string;
  id?: string;
  amount?: number;
  amountCents?: number;
  reason?: "duplicate" | "fraudulent" | "requested_by_customer";
  metadata?: Record<string, string>;
};

// payment/refund@1's id: a pi_... is a PaymentIntent, a ch_... or py_... a charge.
function target(input: Input) {
  if (input.paymentIntent || input.charge) return { payment_intent: input.paymentIntent, charge: input.charge };
  if (input.id?.startsWith("pi_")) return { payment_intent: input.id };
  if (input.id && /^(ch|py)_/.test(input.id)) return { charge: input.id };
  throw fail("invalid_input", "give paymentIntent (pi_...), charge (ch_...) or an id that is one of them");
}

export default async function execute(input: Input, ctx: Ctx) {
  const r = await post(ctx, "/v1/refunds", {
    ...target(input),
    amount: input.amount ?? input.amountCents,
    reason: input.reason,
    metadata: input.metadata,
  });
  return {
    id: String(r.id),
    refundId: String(r.id),
    status: String(r.status),
    provider: "stripe" as const,
    amount: r.amount,
    currency: String(r.currency),
    paymentIntent: r.payment_intent ?? null,
    charge: r.charge ?? null,
  };
}
