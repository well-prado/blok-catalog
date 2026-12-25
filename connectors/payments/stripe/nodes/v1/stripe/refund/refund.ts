// stripe/refund@1: refunds a PaymentIntent or a charge, amount in minor units (the whole rest when absent); implements
// payment/refund@1. ctx.stepKey is the Idempotency-Key (lib/client.ts): a retried or replayed step gets the same refund
// back, never a second one.
import type { Ctx } from "../lib/client";
import { refund, type RefundInput } from "../lib/refund";

export default async function execute(input: RefundInput, ctx: Ctx) {
  return refund(input, ctx);
}
