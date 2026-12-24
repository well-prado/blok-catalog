// tapfiliate/create-customer@1: The customer id is unique in the account: a repeat is refused and makes nobody.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  customerId: string;
  referralCode?: string;
  clickId?: string;
  coupon?: string;
  trackingId?: string;
  trial?: boolean;
};
type Output = { id: string; affiliateId: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.referralCode && !input.clickId && !input.coupon && !input.trackingId) throw fail("invalid_input", "say who sent them: referralCode, clickId, coupon or trackingId");
  const { data } = await call(ctx, "POST", "/customers/", {
    json: { customer_id: input.customerId, referral_code: input.referralCode, click_id: input.clickId, coupon: input.coupon, tracking_id: input.trackingId, status: input.trial ? "trial" : undefined },
  });
  return { id: data.id, affiliateId: data.affiliate?.id ?? null };
}
