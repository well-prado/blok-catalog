// What stripe/refund@1 and @2 share: the refund itself.
import { type Ctx, fail, post } from "./client";

export type RefundInput = {
  paymentIntent?: string;
  charge?: string;
  id?: string;
  amount?: number;
  amountCents?: number;
  reason?: "duplicate" | "fraudulent" | "requested_by_customer";
  metadata?: Record<string, string>;
};

// payment/refund@1's id: a pi_... is a PaymentIntent, a ch_... or py_... a charge.
function target(input: RefundInput) {
  if (input.paymentIntent || input.charge) return { payment_intent: input.paymentIntent, charge: input.charge };
  if (input.id?.startsWith("pi_")) return { payment_intent: input.id };
  if (input.id && /^(ch|py)_/.test(input.id)) return { charge: input.id };
  throw fail("invalid_input", "give paymentIntent (pi_...), charge (ch_...) or an id that is one of them");
}

// All that is left when no amount is given: the nodes decide whether that may be left unsaid.
export async function refund(input: RefundInput, ctx: Ctx) {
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

// What a refund node takes from @2 on: a part, or the whole rest said out loud. A template that reads nothing leaves
// its key out, and that must never turn into a refund of everything.
export function partOrFull(input: { amountCents?: number; full?: boolean }): number | undefined {
  const { amountCents, full } = input;
  if (full === true && amountCents === undefined) return undefined;
  if (full === undefined && Number.isSafeInteger(amountCents) && amountCents! >= 1) return amountCents;
  throw fail("invalid_input", "give amountCents, a positive whole number, or full: true for all that is left: one of them");
}
