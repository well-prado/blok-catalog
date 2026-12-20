// paypal/refund@1: refunds a capture, in part (amountCents + currency) or what is left (no amount, an empty body).
// ctx.stepKey is the PayPal-Request-Id, so a retried or replayed step answers the first refund and never refunds twice.
import { type Ctx, call, currencyOf, fail, requestId, toCents, toValue } from "../lib/client.ts";

type Input = { id: string; amountCents?: number; currency?: string; noteToPayer?: string; invoiceId?: string };

export default async function execute(input: Input, ctx: Ctx) {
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
