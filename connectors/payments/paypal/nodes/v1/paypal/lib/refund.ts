// What paypal/refund@1 and @2 share: the refund itself.
import { type Ctx, call, currencyOf, fail, requestId, toCents, toValue } from "./client.ts";

export type RefundInput = { id: string; amountCents?: number; currency?: string; noteToPayer?: string; invoiceId?: string };

// All that is left when no amount is given: the nodes decide whether that may be left unsaid.
export async function refund(input: RefundInput, ctx: Ctx) {
  const body: Record<string, unknown> = {};
  if (input.amountCents !== undefined) {
    if (!input.currency) throw fail("invalid_input", "a partial refund (amountCents) needs the capture's currency");
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 1) throw fail("invalid_input", "amountCents must be a positive whole number");
    const currency = currencyOf(input.currency);
    body.amount = { value: toValue(input.amountCents, currency), currency_code: currency };
  }
  if (input.noteToPayer) body.note_to_payer = input.noteToPayer;
  if (input.invoiceId) body.invoice_id = input.invoiceId;

  const path = `/v2/payments/captures/${encodeURIComponent(input.id)}/refund`;
  const r = await call(ctx, path, { body, requestId: requestId(ctx.stepKey), what: "refund capture" });
  if (typeof r.id !== "string" || typeof r.status !== "string")
    throw fail("upstream_unavailable", "PayPal answered the refund without an id or status; retry the step (the same PayPal-Request-Id reads its answer)");
  const currency = typeof r.amount?.currency_code === "string" ? r.amount.currency_code : null;
  return { id: r.id, status: r.status, provider: "paypal" as const, captureId: input.id, amountCents: toCents(r.amount?.value, currency), currency };
}

// The capture's own currency, for a caller that only knows how much to give back (payment/refund@2 has no currency).
export async function captureCurrency(id: string, ctx: Ctx): Promise<string> {
  const capture = await call(ctx, `/v2/payments/captures/${encodeURIComponent(id)}`, { method: "GET", what: "read the capture" });
  const currency = capture.amount?.currency_code;
  if (typeof currency !== "string") throw fail("upstream_unavailable", "PayPal answered the capture without its currency");
  return currency;
}

// What a refund node takes from @2 on: a part, or the whole rest said out loud. A template that reads nothing leaves
// its key out, and that must never turn into a refund of everything.
export function partOrFull(input: { amountCents?: number; full?: boolean }): number | undefined {
  const { amountCents, full } = input;
  if (full === true && amountCents === undefined) return undefined;
  if (full === undefined && Number.isSafeInteger(amountCents) && amountCents! >= 1) return amountCents;
  throw fail("invalid_input", "give amountCents, a positive whole number, or full: true for all that is left: one of them");
}
