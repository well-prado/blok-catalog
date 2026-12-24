// msgraph/list-channels@1: Lists a team's channels.
import { graph, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { teamId: string };
type Output = { channels: { id: string; name: string; type: string; url: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await graph(ctx, "GET", `/v1.0/teams/${encodeURIComponent(input.teamId)}/channels`);
  return { channels: body.value.map((c: any) => ({ id: c.id, name: c.displayName ?? "", type: c.membershipType ?? "standard", url: c.webUrl ?? null })) };
}
