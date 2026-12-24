// emelia/get-campaign-stats@1: Reads how a campaign is doing. Emelia answers 503 while it counts: BLOK tries
// again.
import { call, type Ctx } from "../lib/client.ts";

type Input = { campaignId: string; from?: string; to?: string };
type Output = {
  contacts: number;
  contacted: number;
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  invited: number;
  accepted: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/stats/advanced", { query: { campaignId: input.campaignId, start: input.from, end: input.to } });
  const g = data.global ?? {};
  return {
    contacts: g.contacts ?? 0, contacted: g.contacted ?? 0, sent: g.sent ?? 0, opened: g.opened ?? 0, clicked: g.clicked ?? 0, replied: g.replied ?? 0, bounced: g.bounced ?? 0, unsubscribed: g.unsubscribed ?? 0,
    invited: g.invited ?? 0, accepted: g.accepted ?? 0,
  };
}
