// webflow/list-items@1: Lists a collection's items.
import { call, type Ctx, itemsPath, itemOf } from "../lib/client.ts";

type Input = { collectionId: string; slug?: string; name?: string; limit?: number; offset?: number };
type Output = {
  items: { id: string; fields: unknown; draft: boolean; archived: boolean; publishedAt: string | null; updatedAt: string }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", itemsPath(input.collectionId), { query: { slug: input.slug, name: input.name, limit: input.limit ?? 100, offset: input.offset } });
  return { items: data.items.map(itemOf), total: data.pagination.total };
}
