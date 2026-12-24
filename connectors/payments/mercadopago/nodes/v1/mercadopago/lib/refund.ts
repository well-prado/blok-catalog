// What mercadopago/refund@1 and @2 share: the refund itself.
import { fail, idempotencyKey, mercadopago, toAmount, toCents, type Ctx } from "./client";

export type RefundInput = { id: string; amountCents?: number };

// All that is left when no amount is given: the nodes decide whether that may be left unsaid.
export async function refund(input: RefundInput, ctx: Ctx) {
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

// What a refund node takes from @2 on: a part, or the whole rest said out loud. A template that reads nothing leaves
// its key out, and that must never turn into a refund of everything.
export function partOrFull(input: { amountCents?: number; full?: boolean }): number | undefined {
  const { amountCents, full } = input;
  if (full === true && amountCents === undefined) return undefined;
  if (full === undefined && Number.isSafeInteger(amountCents) && amountCents! >= 1) return amountCents;
  throw fail("invalid_input", "give amountCents, a positive whole number, or full: true for all that is left: one of them");
}
