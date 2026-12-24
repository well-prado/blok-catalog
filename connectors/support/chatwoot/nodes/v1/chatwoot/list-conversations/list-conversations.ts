// chatwoot/list-conversations@1: Lists conversations, 25 a page, the ones with the newest activity first.
import { call, type Ctx, conversationOf } from "../lib/client.ts";

type Input = {
  status?: "open" | "resolved" | "pending" | "snoozed" | "all";
  inboxId?: number;
  labels?: string[];
  assignee?: "me" | "unassigned" | "assigned" | "all";
  query?: string;
  page?: number;
};
type Output = {
  conversations: { id: number; status: string; inboxId: number; contactId: number | null; contactName: string | null; assigneeId: number | null; labels: string[]; unread: number; updatedAt: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/conversations", {
    query: { status: input.status, inbox_id: input.inboxId, "labels[]": input.labels, assignee_type: input.assignee, q: input.query, page: input.page },
  });
  const meta = data.data.meta;
  return { conversations: data.data.payload.map(conversationOf), total: { me: meta.mine_count, unassigned: meta.unassigned_count, assigned: meta.assigned_count, all: meta.all_count }[input.assignee ?? "all"] ?? 0 };
}
