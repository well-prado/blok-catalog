// lemlist/add-lead@1: Adds a person to a campaign. One who is in it already is conflict and nothing changes, so a
// repeat never adds twice.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  campaignId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  jobTitle?: string;
  linkedinUrl?: string;
  phone?: string;
  icebreaker?: string;
  variables?: Record<string, unknown>;
  skipIfElsewhere?: boolean;
};
type Output = { id: string; contactId: string | null; campaignName: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { campaignId, variables, skipIfElsewhere, ...lead } = input;
  const { data } = await call(ctx, "POST", `/campaigns/${encodeURIComponent(campaignId)}/leads/`, { query: { deduplicate: skipIfElsewhere || undefined }, json: { ...variables, ...lead } });
  return { id: data._id, contactId: data.contactId ?? null, campaignName: data.campaignName ?? "" };
}
