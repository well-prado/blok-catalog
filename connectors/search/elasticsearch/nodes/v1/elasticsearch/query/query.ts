// elasticsearch/query@1: Searches documents, by words and by Elasticsearch's own query.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  index: string;
  q?: string;
  filter?: string;
  query?: Record<string, unknown>;
  sort?: unknown[];
  limit?: number;
  cursor?: string;
};
type Output = { hits: unknown[]; total: number; cursor?: string };

const readCursor = (cursor: string) => {
  try {
    return JSON.parse(cursor);
  } catch {
    throw fail("invalid_input", "cursor is not one this node answered");
  }
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const must = [
    ...(input.q ? [{ simple_query_string: { query: input.q, default_operator: "and" } }] : []), ...(input.filter ? [{ query_string: { query: input.filter } }] : []),
  ];
  const size = input.limit ?? 20;
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.index)}/_search`, {
    json: {
      query: input.query ?? (must.length ? { bool: { must } } : { match_all: {} }), size, sort: input.sort, track_total_hits: true,
      search_after: input.cursor === undefined ? undefined : readCursor(input.cursor),
    },
  });
  const { hits } = data.hits;
  const last = hits.at(-1)?.sort;
  return {
    hits: hits.map((h: any) => ({ ...h._source, _id: h._id, _score: h._score })), total: data.hits.total.value,
    ...(last && hits.length === size ? { cursor: JSON.stringify(last) } : {}),
  };
}
