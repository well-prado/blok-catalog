// paypal/capture-order@1: captures an approved order (the money moves here). ctx.stepKey is the PayPal-Request-Id, so a
// retried or replayed step answers the first capture and never captures twice. A capture PayPal answers DECLINED is
// provider_rejected, never a success.
import { type Ctx, call, fail, requestId, toCents } from "../lib/client.ts";

export default async function execute(input: { orderId: string }, ctx: Ctx) {
  const path = `/v2/checkout/orders/${encodeURIComponent(input.orderId)}/capture`;
  const order = await call(ctx, path, { body: {}, requestId: requestId(ctx.stepKey), what: "capture order" });
  const capture = order.purchase_units?.[0]?.payments?.captures?.[0];
  if (typeof order.status !== "string" || typeof capture?.id !== "string" || typeof capture?.status !== "string")
    throw fail("upstream_unavailable", "PayPal answered the capture without a capture id or status; retry the step (the same PayPal-Request-Id reads its answer)");
  if (capture.status === "DECLINED" || capture.status === "FAILED")
    throw fail("provider_rejected", `PayPal declined the capture ${capture.id} (${capture.status})`);
  const currency = typeof capture.amount?.currency_code === "string" ? capture.amount.currency_code : null;
  return {
    orderId: typeof order.id === "string" ? order.id : input.orderId,
    status: order.status,
    captureId: capture.id,
    captureStatus: capture.status,
    amountCents: toCents(capture.amount?.value, currency),
    currency,
  };
}
