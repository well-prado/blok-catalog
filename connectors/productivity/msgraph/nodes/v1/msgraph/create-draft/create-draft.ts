// msgraph/create-draft@1: Writes an email in the Drafts folder, new or as an answer, for a person to look at and
// send.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { graph, mailbox, fail, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = {
  user?: string;
  to?: string[];
  cc?: string[];
  subject?: string;
  text: string;
  html?: boolean;
  replyToMessageId?: string;
};
type Output = { status: "created" | "maybe_created"; messageId?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (!input.replyToMessageId && !input.to?.length) throw fail("invalid_input", "give to, or replyToMessageId");
  const recipients = (list?: string[]) => list?.map((address) => ({ emailAddress: { address } }));
  const message = { subject: input.subject, body: { contentType: input.html ? "html" : "text", content: input.text }, toRecipients: recipients(input.to), ccRecipients: recipients(input.cc) };
  const messages = `${mailbox(ctx, input.user)}/messages`;
  const maybe = "; the draft may have been created";
  const { body } = input.replyToMessageId
    ? await graph(ctx, "POST", `${messages}/${encodeURIComponent(input.replyToMessageId)}/createReply`, { body: { message }, maybe })
    : await graph(ctx, "POST", messages, { body: message, maybe });
  return { status: "created", messageId: body.id, url: body.webLink };
}
