// instantly/get-campaign-numbers@1: Answers what the campaigns did: leads, e-mails, opens, replies, bounces.
import { call, type Ctx } from "../lib/client.ts";

type Input = { campaignId?: string; from?: string; to?: string };
type Output = {
  campaigns: { id: string; name: string; leads: number; contacted: number; sent: number; opened: number; replied: number; clicked: number; bounced: number; unsubscribed: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v2/campaigns/analytics", { query: { id: input.campaignId, start_date: input.from, end_date: input.to } });
  return {
    campaigns: data.map((c: any) => ({
      id: c.campaign_id, name: c.campaign_name, leads: c.leads_count ?? 0, contacted: c.contacted_count, sent: c.emails_sent_count, opened: c.open_count, replied: c.reply_count,
      clicked: c.link_click_count, bounced: c.bounced_count, unsubscribed: c.unsubscribed_count,
    })),
  };
}
