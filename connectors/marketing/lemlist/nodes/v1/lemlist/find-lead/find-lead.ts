// lemlist/find-lead@1: Finds a person's leads by e-mail, one per campaign.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string };
type Output = {
  leads: { id: string; state: string; leadStatus: string; paused: boolean; campaignId: string | null; campaignName: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/leads/${encodeURIComponent(input.email)}`, { query: { version: "v2" } });
  const leads = (data ?? []).map((l: any) => ({
    id: l._id, state: l.state ?? "", leadStatus: l.status ?? "", paused: l.isPaused === true, campaignId: l.campaign?.id ?? null, campaignName: l.campaign?.name ?? null,
  }));
  return { leads };
}
