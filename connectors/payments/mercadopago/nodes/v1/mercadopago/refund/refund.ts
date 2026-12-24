// mercadopago/refund@1: refunds all that is left of a payment, or amountCents of it (POST /v1/payments/{id}/refunds),
// keyed by ctx.stepKey so a replayed step answers the same refund.
import type { Ctx } from "../lib/client";
import { refund, type RefundInput } from "../lib/refund";

export default async function execute(input: RefundInput, ctx: Ctx) {
  return refund(input, ctx);
}
