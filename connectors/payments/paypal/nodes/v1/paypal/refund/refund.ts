// paypal/refund@1: refunds a capture, in part (amountCents + currency) or what is left (no amount, an empty body).
// ctx.stepKey is the PayPal-Request-Id, so a retried or replayed step answers the first refund and never refunds twice.
import type { Ctx } from "../lib/client.ts";
import { refund, type RefundInput } from "../lib/refund.ts";

export default async function execute(input: RefundInput, ctx: Ctx) {
  return refund(input, ctx);
}
