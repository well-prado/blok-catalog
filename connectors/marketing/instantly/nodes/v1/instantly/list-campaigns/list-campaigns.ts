// instantly/list-campaigns@1: Lists the campaigns.
import { call, type Ctx, campaignState } from "../lib/client.ts";

type Input = { search?: string; after?: string; limit?: number };
type Output = {
  campaigns: { id: string; name: string; state: "draft" | "active" | "paused" | "completed" | "running_subsequences" | "account_suspended" | "accounts_unhealthy" | "bounce_protect" | "unknown" }[];
  next: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v2/campaigns", { query: { search: input.search, limit: input.limit, starting_after: input.after } });
  return { campaigns: data.items.map((c: any) => ({ id: c.id, name: c.name, state: campaignState(c.status) })), next: data.next_starting_after ?? null };
}
