// asaas/refund-charge@1: refunds a paid charge, all that is left or `value` reais (or `amountCents`); implements
// payment/refund@1. Asaas takes no idempotency key, so the refund leaves only on the step's first start, with its
// description ctx.stepKey when none is given. A later start never sends: it reads the charge and answers it when a
// refund with that description is there (Asaas keeps it on a Pix refund; a card refund carries none), else fails with
// timeout (it may have refunded).
import type { Ctx } from "../lib/client";
import { refund, type RefundInput } from "../lib/refund";

export default async function execute(input: RefundInput, ctx: Ctx) {
  return refund(input, ctx);
}
