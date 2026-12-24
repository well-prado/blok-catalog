// gmail/trash-message@1: Moves a message or a whole conversation to the trash, or back. Gmail empties the trash
// after 30 days.
import { gmail, fail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { messageId?: string; threadId?: string; restore?: boolean };
type Output = { trashed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.messageId === undefined) === (input.threadId === undefined)) throw fail("invalid_input", "give messageId or threadId, one of them");
  const what = input.messageId === undefined ? `threads/${encodeURIComponent(input.threadId!)}` : `messages/${encodeURIComponent(input.messageId)}`;
  await gmail(ctx, "POST", `/gmail/v1/users/me/${what}/${input.restore ? "untrash" : "trash"}`);
  return { trashed: !input.restore };
}
