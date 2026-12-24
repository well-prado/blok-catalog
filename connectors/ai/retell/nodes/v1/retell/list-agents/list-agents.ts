// retell/list-agents@1: Lists the voice and chat agents.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number; cursor?: string };
type Output = { agents: { agentId: string; name: string; channel: string }[]; nextCursor: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/list-agents", { query: { limit: input.limit, pagination_key: input.cursor }, json: {} });
  return {
    agents: (data.items ?? []).map((x: any) => ({ agentId: x.agent_id, name: x.agent_name ?? "", channel: x.channel ?? "" })),
    nextCursor: data.has_more ? data.pagination_key ?? null : null,
  };
}
