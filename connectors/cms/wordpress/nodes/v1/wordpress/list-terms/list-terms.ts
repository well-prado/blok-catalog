// wordpress/list-terms@1: Lists the categories or tags, by name.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taxonomy: "categories" | "tags"; search?: string; page?: number; limit?: number };
type Output = {
  terms: { id: number; name: string; slug: string; count: number; parentId: number }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `/wp-json/wp/v2/${input.taxonomy}`, { query: { search: input.search, page: input.page ?? 1, per_page: input.limit ?? 100 } });
  return { terms: data.map((t: any) => ({ id: t.id, name: t.name, slug: t.slug, count: t.count ?? 0, parentId: t.parent ?? 0 })), total: Number(headers.get("x-wp-total") ?? data.length), pages: Number(headers.get("x-wp-totalpages") ?? 1) };
}
