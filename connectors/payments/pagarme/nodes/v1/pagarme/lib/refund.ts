// What pagarme/refund@1 and @2 share: the refund itself.
import { type Ctx, fail, pagarme, toCharge } from "./client.ts";

export type RefundInput = { id: string; amountCents?: number };

// All that is left when no amount is given: the nodes decide whether that may be left unsaid.
export async function refund(input: RefundInput, ctx: Ctx) {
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

// What a refund node takes from @2 on: a part, or the whole rest said out loud. A template that reads nothing leaves
// its key out, and that must never turn into a refund of everything.
export function partOrFull(input: { amountCents?: number; full?: boolean }): number | undefined {
  const { amountCents, full } = input;
  if (full === true && amountCents === undefined) return undefined;
  if (full === undefined && Number.isSafeInteger(amountCents) && amountCents! >= 1) return amountCents;
  throw fail("invalid_input", "give amountCents, a positive whole number, or full: true for all that is left: one of them");
}
