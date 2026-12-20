// paddle/cancel-subscription@1: cancels a subscription at the period's end (a scheduled cancel) or immediately.
// Paddle takes no idempotency key, so a step that has started before (ctx.stepStarts > 1) reads the subscription
// first: already as asked (canceled; or, for next_billing_period, a cancel scheduled), it is answered and nothing is
// sent again. Sending twice could do no harm beyond a conflict, but the read answers the success the first start had.
import { type Ctx, call, toSubscription } from "../lib/client.ts";

type Input = { id: string; effectiveFrom?: "next_billing_period" | "immediately" };

export default async function execute(input: Input, ctx: Ctx) {
  const from = input.effectiveFrom ?? "next_billing_period";
  const path = `/subscriptions/${encodeURIComponent(input.id)}`;
  if ((ctx.stepStarts ?? 1) > 1) {
    const now = toSubscription((await call(ctx, "GET", path)).data);
    const done = now.status === "canceled" || (from === "next_billing_period" && now.scheduledChange?.action === "cancel");
    if (done) return now;
  }
  const r = await call(ctx, "POST", `${path}/cancel`, { effective_from: from });
  return toSubscription(r.data);
}
