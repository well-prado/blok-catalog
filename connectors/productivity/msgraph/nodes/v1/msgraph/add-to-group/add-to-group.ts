// msgraph/add-to-group@1: Puts somebody in an Entra ID group; who is already there is invalid_input.
import { graph, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { groupId: string; userId: string };
type Output = { added: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await graph(ctx, "POST", `/v1.0/groups/${encodeURIComponent(input.groupId)}/members/$ref`, {
    body: { "@odata.id": `https://graph.microsoft.com/v1.0/directoryObjects/${encodeURIComponent(input.userId)}` },
  });
  return { added: true };
}
