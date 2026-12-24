// instantly/set-campaign@1: Starts or pauses a campaign. A started one writes to its leads.
import { call, type Ctx, campaignState } from "../lib/client.ts";

type Input = { campaignId: string; running: boolean };
type Output = { state: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/api/v2/campaigns/${encodeURIComponent(input.campaignId)}/${input.running ? "activate" : "pause"}`);
  return { state: campaignState(data.status) };
}
