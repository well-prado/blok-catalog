// intercom/reply-conversation@1: Answers a conversation as a teammate, or leaves a note only the team sees.
// Intercom takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx, pathId } from "../lib/client.ts";

type Input = { conversationId: string; adminId: string; body: string; note?: boolean; attachmentUrls?: string[] };
type Output = { status: "sent" | "maybe_sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  await call(ctx, "POST", `/conversations/${pathId(input.conversationId)}/reply`, {
    json: { message_type: input.note ? "note" : "comment", type: "admin", admin_id: input.adminId, body: input.body, attachment_urls: input.attachmentUrls }, write: true,
  });
  return { status: "sent" };
}
