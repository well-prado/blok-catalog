// gmail/send-draft@1: Sends a draft, for example one a person has read and approved.
// Gmail takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { draftId: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; threadId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/drafts/send", { id: input.draftId }, "; the draft may have been sent");
  return { status: "sent", messageId: got.id, threadId: got.threadId };
}
