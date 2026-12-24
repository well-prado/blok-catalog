// zendesk/search-tickets@1: Finds tickets by words, status, tag, who asked or dates, the last changed first.
import { call, fail, type Ctx, ticketOf } from "../lib/client.ts";

type Input = { query: string; page?: number; limit?: number };
type Output = {
  tickets: { ticketId: number; subject: string; description: string; status: string; priority: string | null; type: string | null; requesterId: number; assigneeId: number | null; groupId: number | null; tags: string[]; createdAt: string; updatedAt: string; url: string }[];
  total: number;
  nextPage: number | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.query.trim()) throw fail("invalid_input", "query is empty");
  const page = input.page ?? 1;
  const { data } = await call(ctx, "GET", "/api/v2/search.json", {
    query: { query: `type:ticket ${input.query}`, sort_by: "updated_at", sort_order: "desc", page, per_page: input.limit ?? 50 },
  });
  return { tickets: data.results.map((t: any) => ticketOf(ctx, t)), total: data.count ?? data.results.length, nextPage: data.next_page ? page + 1 : null };
}
