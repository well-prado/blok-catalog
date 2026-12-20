// mercadopago/refund@1: refunds all that is left of a payment, or amountCents of it (POST /v1/payments/{id}/refunds),
// keyed by ctx.stepKey so a replayed step answers the same refund.
import { fail, idempotencyKey, mercadopago, toAmount, toCents, type Ctx } from "../lib/client";

export default async function execute(input: { id: string; amountCents?: number }, ctx: Ctx) {
  const id = String(input?.id ?? "");
  if (!/^[0-9]+$/.test(id)) throw fail("invalid_input", "id must be a Mercado Pago payment id (digits)");
  const body = input.amountCents === undefined ? {} : { amount: toAmount(input.amountCents) };
  const r = await mercadopago(ctx).call("POST", `/v1/payments/${id}/refunds`, body, idempotencyKey(ctx));
  if (r?.id == null) throw fail("timeout", "Mercado Pago answered without a refund id; it may have acted: a retry with the same step key answers what it made");
  return {
    id: String(r.id),
    status: String(r.status ?? "approved"),
    provider: "mercadopago",
    paymentId: String(r.payment_id ?? id),
    amountCents: toCents(r.amount),
    dateCreated: r.date_created == null ? null : String(r.date_created),
  };
}
