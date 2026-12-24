// stripe/create-checkout-session@1: Makes a page hosted by Stripe where a customer pays once, subscribes, or saves
// a card.
import { post, fail, type Ctx } from "../lib/client.ts";

type Input = {
  mode: "payment" | "subscription" | "setup";
  items?: { price?: string; name?: string; amount?: number; currency?: string; interval?: "day" | "week" | "month" | "year"; quantity?: number }[];
  successUrl: string;
  cancelUrl?: string;
  customer?: string;
  customerEmail?: string;
  currency?: string;
  clientReferenceId?: string;
  allowPromotionCodes?: boolean;
  trialDays?: number;
  expiresAt?: number;
  metadata?: Record<string, unknown>;
};
type Output = { sessionId: string; url: string; expiresAt: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.mode !== "setup" && !input.items?.length) throw fail("invalid_input", "give at least one item");
  const line_items = input.items?.map((x, at) => {
    const quantity = x.quantity ?? 1;
    if (x.price) return { price: x.price, quantity };
    if (!x.name || x.amount === undefined || !x.currency) throw fail("invalid_input", `items[${at}] needs price, or name, amount and currency`);
    const recurring = x.interval && { interval: x.interval };
    return { price_data: { currency: x.currency.toLowerCase(), unit_amount: x.amount, product_data: { name: x.name }, recurring }, quantity };
  });
  const session = await post(ctx, "/v1/checkout/sessions", {
    mode: input.mode, line_items, success_url: input.successUrl, cancel_url: input.cancelUrl, customer: input.customer, customer_email: input.customerEmail,
    currency: input.currency?.toLowerCase(), client_reference_id: input.clientReferenceId, allow_promotion_codes: input.allowPromotionCodes,
    subscription_data: input.trialDays && { trial_period_days: input.trialDays }, expires_at: input.expiresAt, metadata: input.metadata,
  });
  return { sessionId: session.id, url: session.url, expiresAt: session.expires_at };
}
