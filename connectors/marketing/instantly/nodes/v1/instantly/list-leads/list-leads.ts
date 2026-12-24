// instantly/list-leads@1: Lists leads, of a campaign or a list, or those a word finds.
import { call, type Ctx, leadOf } from "../lib/client.ts";

type Input = { campaignId?: string; listId?: string; search?: string; after?: string; limit?: number };
type Output = {
  leads: { id: string; email: string | null; firstName: string | null; lastName: string | null; company: string | null; campaignId: string | null; status: "active" | "paused" | "completed" | "bounced" | "unsubscribed" | "skipped" | "unknown"; interest: number | null; opens: number; replies: number; clicks: number }[];
  next: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/v2/leads/list", { json: { campaign: input.campaignId, list_id: input.listId, search: input.search, limit: input.limit, starting_after: input.after } });
  return { leads: data.items.map(leadOf), next: data.next_starting_after ?? null };
}
