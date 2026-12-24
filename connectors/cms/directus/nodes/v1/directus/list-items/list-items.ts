// directus/list-items@1: Lists the items of a collection, filtered and sorted.
import { call, type Ctx, itemsOf } from "../lib/client.ts";

type Input = {
  collection: string;
  filter?: Record<string, unknown>;
  search?: string;
  sort?: string[];
  fields?: string[];
  limit?: number;
  page?: number;
};
type Output = { items: unknown[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", itemsOf(input.collection), {
    query: {
      filter: input.filter && JSON.stringify(input.filter), search: input.search, sort: input.sort?.join(","), fields: input.fields?.join(","), limit: input.limit, page: input.page,
      meta: "filter_count",
    },
  });
  return { items: data.data, total: Number(data.meta.filter_count) };
}
