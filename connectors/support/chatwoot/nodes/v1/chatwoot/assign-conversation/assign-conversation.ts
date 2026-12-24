// chatwoot/assign-conversation@1: Gives a conversation to an agent or a team.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { conversationId: number; assigneeId?: number; teamId?: number };
type Output = { assigned: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.assigneeId === undefined) === (input.teamId === undefined)) throw fail("invalid_input", "give either assigneeId or teamId");
  await call(ctx, "POST", `/conversations/${input.conversationId}/assignments`, { json: { assignee_id: input.assigneeId, team_id: input.teamId } });
  return { assigned: true };
}
