// msgraph/list-messages@1: Lists a mailbox folder's messages, newest first, a page at a time.
import { graph, mailbox, fail, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = {
  user?: string;
  folder?: string;
  search?: string;
  unreadOnly?: boolean;
  limit?: number;
  cursor?: string;
};
type Output = {
  messages: { id: string; subject: string; from: string; receivedAt: string; preview: string; read: boolean; hasAttachments: boolean }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.search && input.unreadOnly) throw fail("invalid_input", "give search or unreadOnly, not both");
  const q = new URLSearchParams({ $top: String(input.limit ?? 25), $select: "id,subject,from,receivedDateTime,bodyPreview,isRead,hasAttachments" });
  if (input.search) q.set("$search", JSON.stringify(input.search));
  else q.set("$orderby", "receivedDateTime desc");
  // Graph asks for the sorted field first in the filter.
  if (input.unreadOnly) q.set("$filter", "receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false");
  const first = `${mailbox(ctx, input.user)}/mailFolders/${encodeURIComponent(input.folder ?? "inbox")}/messages?${q}`;
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, first));
  const messages = body.value.map((m: any) => ({
    id: m.id, subject: m.subject ?? "", from: m.from?.emailAddress?.address ?? "", receivedAt: m.receivedDateTime,
    preview: m.bodyPreview ?? "", read: m.isRead ?? false, hasAttachments: m.hasAttachments ?? false,
  }));
  return { messages, cursor: nextPage(body) };
}
