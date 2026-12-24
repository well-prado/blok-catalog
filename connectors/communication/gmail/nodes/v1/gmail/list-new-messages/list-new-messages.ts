// gmail/list-new-messages@1: Lists the messages that arrived since a point in the mailbox's history, for a
// workflow that runs on a schedule.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { historyId?: string; labelId?: string };
type Output = { messages: { id: string; threadId: string }[]; historyId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.historyId) return { messages: [], historyId: String((await gmail(ctx, "GET", "/gmail/v1/users/me/profile")).historyId) };
  const label = input.labelId ?? "INBOX";
  const found = new Map<string, { id: string; threadId: string }>();
  let historyId = input.historyId;
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({ startHistoryId: input.historyId, historyTypes: "messageAdded", labelId: label, ...(pageToken ? { pageToken } : {}) });
    const got = await gmail(ctx, "GET", `/gmail/v1/users/me/history?${q}`);
    for (const x of (got.history ?? []).flatMap((h: any) => h.messagesAdded ?? []))
      if (!x.message.labelIds || x.message.labelIds.includes(label)) found.set(x.message.id, { id: x.message.id, threadId: x.message.threadId });
    historyId = String(got.historyId ?? historyId);
    pageToken = got.nextPageToken;
  } while (pageToken);
  return { messages: [...found.values()], historyId };
}
