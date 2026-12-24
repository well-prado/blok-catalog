// gmail/create-draft@1: Writes a draft for a person to check and send.
// Gmail takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { fail, gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";
import { mail } from "../lib/mime.ts";
import { answerTo } from "../lib/thread.ts";

type Input = {
  to?: string;
  subject?: string;
  replyToMessageId?: string;
  text?: string;
  html?: string;
  cc?: string;
  bcc?: string;
  attachments?: { filename: string; contentBase64: string; contentType?: string }[];
};
type Output = { status: "created" | "maybe_created"; draftId?: string; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { replyToMessageId, ...given } = input;
  if (!replyToMessageId && (!given.to || given.subject === undefined)) throw fail("invalid_input", "give to and subject, or replyToMessageId");
  const { threadId, ...thread } = replyToMessageId ? await answerTo(ctx, replyToMessageId) : { threadId: undefined, to: "", subject: "" };
  const { raw } = mail({ ...thread, ...given, to: given.to ?? thread.to, subject: given.subject ?? thread.subject });
  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/drafts", { message: { raw, ...(threadId ? { threadId } : {}) } }, "; the draft may have been created");
  return { status: "created", draftId: got.id, messageId: got.message?.id };
}
