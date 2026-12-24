// emelia/pause-campaign@1: Pauses a campaign.
import { call, type Ctx } from "../lib/client.ts";

type Input = { campaignId: string };
type Output = { status: "paused" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/advanced/campaigns/${encodeURIComponent(input.campaignId)}/pause`, { write: true });
  return { status: "paused" };
}
