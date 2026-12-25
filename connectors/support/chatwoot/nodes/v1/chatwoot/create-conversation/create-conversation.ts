// chatwoot/create-conversation@1: Opens a conversation with a contact in an inbox.
// Chatwoot takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  contactId: number;
  inboxId: number;
  message?: string;
  status?: "open" | "pending" | "resolved";
  assigneeId?: number;
  customAttributes?: Record<string, unknown>;
};
type Output = { status: "created" | "maybe_created"; conversationId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/conversations", {
    json: {
      contact_id: input.contactId, inbox_id: input.inboxId, status: input.status, assignee_id: input.assigneeId, custom_attributes: input.customAttributes,
      message: input.message ? { content: input.message } : undefined,
    },
    write: true,
  });
  return { status: "created", conversationId: data.id };
}
