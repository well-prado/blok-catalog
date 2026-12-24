// highlevel/send-message@1: Sends a contact an SMS, a WhatsApp, an Instagram, a Facebook or an e-mail message.
// HighLevel takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  contactId: string;
  channel: "SMS" | "WhatsApp" | "IG" | "FB" | "Email" | "Live_Chat";
  text?: string;
  subject?: string;
  html?: string;
  attachments?: string[];
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string; conversationId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (input.channel === "Email" ? !input.html : !input.text && !input.attachments?.length) {
    throw fail("invalid_input", input.channel === "Email" ? "an e-mail needs html" : "give text or attachments");
  }
  const { data } = await call(ctx, "POST", "/conversations/messages", {
    json: {
      type: input.channel, contactId: input.contactId, message: input.text, subject: input.subject, html: input.html,
      attachments: input.attachments,
    },
    write: true,
  });
  return { status: "sent", messageId: data.messageId ?? data.emailMessageId, conversationId: data.conversationId };
}
