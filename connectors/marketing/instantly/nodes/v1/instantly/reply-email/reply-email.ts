// instantly/reply-email@1: Answers an e-mail in its thread.
// Instantly takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { emailId: string; mailbox: string; subject: string; text?: string; html?: string; cc?: string[] };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (!input.text && !input.html) throw fail("invalid_input", "give text or html");
  const { data } = await call(ctx, "POST", "/api/v2/emails/reply", {
    json: { reply_to_uuid: input.emailId, eaccount: input.mailbox, subject: input.subject, body: { text: input.text, html: input.html }, cc_address_email_list: input.cc?.join(",") }, write: true,
  });
  return { status: "sent", id: data.id };
}
