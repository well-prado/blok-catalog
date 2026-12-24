// mailchimp/get-report@1: Reads how a sent campaign did: opens, clicks, bounces and people who left.
import { call, type Ctx } from "../lib/client.ts";

type Input = { campaignId: string };
type Output = {
  sent: number;
  opens: number;
  openRate: number;
  clicks: number;
  clickRate: number;
  unsubscribed: number;
  bounces: number;
  abuseReports: number;
  sentAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: r } = await call(ctx, "GET", `/3.0/reports/${encodeURIComponent(input.campaignId)}`);
  return {
    sent: r.emails_sent ?? 0, opens: r.opens?.unique_opens ?? 0, openRate: r.opens?.open_rate ?? 0, clicks: r.clicks?.unique_subscriber_clicks ?? 0, clickRate: r.clicks?.click_rate ?? 0,
    unsubscribed: r.unsubscribed ?? 0, bounces: (r.bounces?.hard_bounces ?? 0) + (r.bounces?.soft_bounces ?? 0), abuseReports: r.abuse_reports ?? 0, sentAt: r.send_time || null,
  };
}
