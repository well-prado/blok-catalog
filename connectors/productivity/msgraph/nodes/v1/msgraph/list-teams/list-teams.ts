// msgraph/list-teams@1: Lists the teams a person is in.
import { graph, mailbox, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user?: string };
type Output = { teams: { id: string; name: string; description: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await graph(ctx, "GET", `${mailbox(ctx, input.user)}/joinedTeams`);
  return { teams: body.value.map((t: any) => ({ id: t.id, name: t.displayName ?? "", description: t.description ?? "" })) };
}
