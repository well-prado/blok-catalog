// intercom/search-conversations@1: Finds conversations by state, contact, who has them, or when they changed, the
// last changed first.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  state?: "open" | "closed" | "snoozed";
  contactId?: string;
  adminId?: string;
  updatedAfter?: number;
  limit?: number;
  cursor?: string;
};
type Output = {
  conversations: { conversationId: string; title: string | null; state: string; read: boolean; priority: boolean; contactIds: string[]; adminId: string | null; firstMessage: string; createdAt: number; updatedAt: number; waitingSince: number | null }[];
  total: number;
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.updatedAfter ?? 0) < 0) throw fail("invalid_input", "updatedAfter is Unix seconds");
  const value = [
    input.state && { field: "state", operator: "=", value: input.state }, input.contactId && { field: "contact_ids", operator: "=", value: input.contactId },
    input.adminId && { field: "admin_assignee_id", operator: "=", value: input.adminId }, { field: "updated_at", operator: ">", value: input.updatedAfter ?? 0 },
  ].filter(Boolean);
  const { data } = await call(ctx, "POST", "/conversations/search", {
    json: { query: { operator: "AND", value }, sort: { field: "updated_at", order: "descending" }, pagination: { per_page: input.limit ?? 50, starting_after: input.cursor } },
  });
  const conversations = data.conversations.map((c: any) => ({
    conversationId: String(c.id), title: c.title ?? null, state: c.state ?? "", read: Boolean(c.read), priority: c.priority === "priority", contactIds: (c.contacts?.contacts ?? []).map((x: any) => x.id),
    adminId: c.admin_assignee_id ? String(c.admin_assignee_id) : null, firstMessage: c.source?.body ?? "", createdAt: c.created_at, updatedAt: c.updated_at, waitingSince: c.waiting_since ?? null,
  }));
  return { conversations, total: data.total_count ?? conversations.length, cursor: data.pages?.next?.starting_after ?? null };
}
