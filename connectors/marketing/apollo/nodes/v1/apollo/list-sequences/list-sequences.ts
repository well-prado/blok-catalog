// apollo/list-sequences@1: Lists the team's e-mail sequences.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name?: string; page?: number; limit?: number };
type Output = { sequences: { id: string; name: string; active: boolean; archived: boolean }[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/emailer_campaigns/search", { query: { q_name: input.name, page: input.page, per_page: input.limit } });
  return {
    sequences: data.emailer_campaigns.map((x: any) => ({ id: x.id, name: x.name, active: x.active === true, archived: x.archived === true })),
    total: data.pagination?.total_entries ?? data.emailer_campaigns.length,
  };
}
