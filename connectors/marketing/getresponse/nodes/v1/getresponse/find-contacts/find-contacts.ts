// getresponse/find-contacts@1: Finds contacts by address, name or list.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email?: string; exact?: boolean; name?: string; campaignId?: string; limit?: number; page?: number };
type Output = {
  contacts: { id: string; email: string; name: string | null; campaignId: string; campaign: string; createdAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/contacts", {
    query: {
      "query[email]": input.email, "query[name]": input.name, "query[campaignId]": input.campaignId, additionalFlags: input.exact ? "exactMatch" : undefined, perPage: input.limit ?? 100,
      page: input.page,
    },
  });
  return {
    contacts: data.map((c: any) => ({ id: c.contactId, email: c.email, name: c.name || null, campaignId: c.campaign.campaignId, campaign: c.campaign.name ?? "", createdAt: c.createdOn })),
  };
}
