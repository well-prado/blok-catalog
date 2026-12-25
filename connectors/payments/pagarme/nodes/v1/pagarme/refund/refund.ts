// pagarme/refund@1 (implements payment/refund@1): cancels a charge (DELETE /charges/{id}), all that is left or
// amountCents. On a paid charge that is a refund (estorno); on an unpaid one it cancels it. ctx.stepKey is the
// Idempotency-Key, so a retried step gets the first answer back. The charge is read first: a first start refuses an
// amount above what is left before sending anything, and a later start whose charge is already fully canceled answers
// it without sending again.
import type { Ctx } from "../lib/client.ts";
import { refund, type RefundInput } from "../lib/refund.ts";

export default async function execute(input: RefundInput, ctx: Ctx) {
  return refund(input, ctx);
}
