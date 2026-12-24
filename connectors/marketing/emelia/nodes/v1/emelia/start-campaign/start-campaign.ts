// emelia/start-campaign@1: Starts a campaign, or goes on with a paused one. One already running is a conflict.
import { call, type Ctx } from "../lib/client.ts";

type Input = { campaignId: string };
type Output = { status: "running" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/advanced/campaigns/${encodeURIComponent(input.campaignId)}/start`, { write: true });
  return { status: "running" };
}
