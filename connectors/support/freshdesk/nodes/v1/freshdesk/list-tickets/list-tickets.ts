// freshdesk/list-tickets@1: Lists tickets, the last updated first, a page at a time.
import { call, type Ctx, ticketOf } from "../lib/client.ts";

type Input = { updatedSince?: string; email?: string; limit?: number; page?: number };
type Output = {
  tickets: { id: string; subject: string; status: "open" | "pending" | "resolved" | "closed" | "other"; priority: "low" | "medium" | "high" | "urgent"; requesterId: string; updatedAt: string }[];
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/api/v2/tickets", {
    query: { updated_since: input.updatedSince, email: input.email, per_page: input.limit ?? 30, page: input.page, order_by: "updated_at", order_type: "desc" },
  });
  return { tickets: data.map(ticketOf), more: /rel="?next/.test(headers.get("link") ?? "") };
}
