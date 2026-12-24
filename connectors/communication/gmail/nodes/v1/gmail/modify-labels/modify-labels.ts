// gmail/modify-labels@1: Adds and removes a message's labels. Removing UNREAD marks it read, removing INBOX
// archives it.
import { gmail, fail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { messageId: string; add?: string[]; remove?: string[] };
type Output = { id: string; labelIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.add?.length && !input.remove?.length) throw fail("invalid_input", "give add or remove");
  const path = `/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}/modify`;
  const got = await gmail(ctx, "POST", path, { addLabelIds: input.add ?? [], removeLabelIds: input.remove ?? [] });
  return { id: got.id, labelIds: got.labelIds ?? [] };
}
