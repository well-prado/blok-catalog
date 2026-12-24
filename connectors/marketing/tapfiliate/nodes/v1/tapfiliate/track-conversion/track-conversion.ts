// tapfiliate/track-conversion@1: Records a sale and the commission it earns the affiliate.
// Tapfiliate takes no idempotency key, so a step that has started before does nothing and answers maybe_recorded.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  externalId: string;
  amount: number;
  currency?: string;
  referralCode?: string;
  clickId?: string;
  coupon?: string;
  trackingId?: string;
  customerId?: string;
  commissionType?: string;
};
type Output = {
  status: "recorded" | "maybe_recorded";
  id?: string;
  affiliateId?: string | null;
  commission?: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_recorded" };
  if (!input.referralCode && !input.clickId && !input.coupon && !input.trackingId && !input.customerId) throw fail("invalid_input", "say who sent them: referralCode, clickId, coupon or trackingId");
  const { data } = await call(ctx, "POST", "/conversions/", {
    json: {
      external_id: input.externalId, amount: input.amount, currency: input.currency, referral_code: input.referralCode, click_id: input.clickId, coupon: input.coupon,
      tracking_id: input.trackingId, customer_id: input.customerId, commission_type: input.commissionType,
    },
    write: true,
  });
  return {
    status: "recorded", id: String(data.id), affiliateId: data.affiliate?.id ?? null, commission: (data.commissions ?? []).reduce((sum: number, x: any) => sum + Number(x.amount), 0),
  };
}
