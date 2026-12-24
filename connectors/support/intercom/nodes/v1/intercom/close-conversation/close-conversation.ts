// intercom/close-conversation@1: Closes a conversation, opens it again, or gives it to a teammate or team.
import { call, fail, type Ctx, pathId } from "../lib/client.ts";

type Input = { conversationId: string; adminId: string; action: "close" | "open" | "assign"; assigneeId?: string };
type Output = { state: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.action === "assign" && !input.assigneeId) throw fail("invalid_input", "assign needs assigneeId");
  const { data } = await call(ctx, "POST", `/conversations/${pathId(input.conversationId)}/parts`, {
    json: { message_type: input.action === "assign" ? "assignment" : input.action, type: "admin", admin_id: input.adminId, assignee_id: input.assigneeId },
  });
  return { state: data.state ?? "" };
}
