// paypal/create-order@1: creates an Orders v2 order with intent CAPTURE. amountCents becomes PayPal's decimal string by
// string arithmetic (lib/client.ts). ctx.stepKey is the PayPal-Request-Id, so a retried or replayed step answers the
// order its first start created. Nothing is charged here: the buyer approves at approveUrl, then
// paypal/capture-order@1 moves the money.
import { type Ctx, approveLink, call, currencyOf, fail, requestId, toCents, toValue } from "../lib/client.ts";

type Input = {
  amountCents: number;
  currency: string;
  description?: string;
  referenceId?: string;
  customId?: string;
  invoiceId?: string;
  returnUrl?: string;
  cancelUrl?: string;
  brandName?: string;
};

export default async function execute(input: Input, ctx: Ctx) {
  const currency = currencyOf(input.currency);
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 1) throw fail("invalid_input", "amountCents must be a positive whole number");
  const value = toValue(input.amountCents, currency);
  const unit: Record<string, unknown> = {};
  if (input.referenceId) unit.reference_id = input.referenceId;
  unit.amount = { currency_code: currency, value };
  if (input.description) unit.description = input.description;
  if (input.customId) unit.custom_id = input.customId;
  if (input.invoiceId) unit.invoice_id = input.invoiceId;
  const body: Record<string, unknown> = { intent: "CAPTURE", purchase_units: [unit] };
  if (input.returnUrl || input.cancelUrl || input.brandName) {
    const experience: Record<string, string> = {};
    if (input.returnUrl) experience.return_url = input.returnUrl;
    if (input.cancelUrl) experience.cancel_url = input.cancelUrl;
    if (input.brandName) experience.brand_name = input.brandName;
    experience.user_action = "PAY_NOW";
    body.payment_source = { paypal: { experience_context: experience } };
  }

  const order = await call(ctx, "/v2/checkout/orders", { body, requestId: requestId(ctx.stepKey), what: "create order" });
  if (typeof order.id !== "string" || typeof order.status !== "string")
    throw fail("upstream_unavailable", "PayPal answered the order without an id or status; retry the step (the same PayPal-Request-Id reads its answer)");
  const amount = order.purchase_units?.[0]?.amount;
  return {
    id: order.id,
    status: order.status,
    approveUrl: approveLink(order),
    amountCents: toCents(amount?.value, amount?.currency_code) ?? input.amountCents,
    currency: typeof amount?.currency_code === "string" ? amount.currency_code : currency,
  };
}
