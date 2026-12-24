// kit/list-tags@1: Lists the tags, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number; after?: string };
type Output = { tags: { id: string; name: string }[]; after: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v4/tags", { query: { per_page: input.limit ?? 500, after: input.after } });
  return { tags: data.tags.map((t: any) => ({ id: String(t.id), name: t.name })), after: data.pagination?.has_next_page ? data.pagination.end_cursor : null };
}
