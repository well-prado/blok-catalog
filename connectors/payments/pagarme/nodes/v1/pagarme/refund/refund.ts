// pagarme/refund@1 (implements payment/refund@1): cancels a charge (DELETE /charges/{id}), all that is left or
// amountCents. On a paid charge that is a refund (estorno); on an unpaid one it cancels it. ctx.stepKey is the
// Idempotency-Key, so a retried step gets the first answer back. The charge is read first: a first start refuses an
// amount above what is left before sending anything, and a later start whose charge is already fully canceled answers
// it without sending again.
import { type Ctx, fail, pagarme, toCharge } from "../lib/client.ts";

export default async function execute(input: { id: string; amountCents?: number }, ctx: Ctx) {
  if (!input.id || !/^[\w-]+$/.test(input.id)) throw fail("invalid_input", "id must be a Pagar.me charge id (ch_...)");
  if (input.amountCents !== undefined && (!Number.isInteger(input.amountCents) || input.amountCents < 1))
    throw fail("invalid_input", "amountCents must be a positive integer (cents)");
  const api = pagarme(ctx);
  const path = `/charges/${encodeURIComponent(input.id)}`;
  const replay = (ctx.stepStarts ?? 1) > 1;

  const before = await api.call("GET", path);
  const left = Number(before?.amount ?? 0) - Number(before?.canceled_amount ?? 0);
  if (before?.status === "canceled") {
    if (replay) return { ...toCharge(before), requestedCents: input.amountCents ?? 0 };
    throw fail("conflict", "the charge is already canceled: nothing is left to refund");
  }
  if (before?.status === "failed") throw fail("conflict", "the charge failed: there is nothing to refund");
  // On a later start the first may have refunded already: the Idempotency-Key replays it, so skip the local check.
  if (!replay && input.amountCents !== undefined && input.amountCents > left)
    throw fail("invalid_input", `amountCents ${input.amountCents} is above what is left to refund (${left})`);

  const body = input.amountCents === undefined ? undefined : { amount: input.amountCents };
  const after = await api.call("DELETE", path, body, ctx.stepKey);
  if (!after?.id) throw fail("upstream_unavailable", "Pagar.me answered a charge without an id");
  return { ...toCharge(after), requestedCents: input.amountCents ?? left };
}
