// emelia/list-campaigns@1: Lists the multichannel campaigns.
import { call, type Ctx } from "../lib/client.ts";

type Input = { archived?: boolean };
type Output = { campaigns: { campaignId: string; name: string; campaignStatus: string; createdAt: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/advanced/campaigns", { query: { all: input.archived } });
  return { campaigns: data.campaigns.map((x: any) => ({ campaignId: x._id, name: x.name, campaignStatus: x.status, createdAt: x.createdAt ?? null })) };
}
