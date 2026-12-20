// meilisearch/search@1 (implements search/query@1): POST /indexes/{uid}/search with q, filter, sort and facets. The
// cursor is the offset of the next page; the last page answers none. total is Meilisearch's estimatedTotalHits.
import { checkIndex, fail, meili, type Ctx } from "../lib/client.ts";

type Input = { index: string; q?: string; filter?: string; limit?: number; cursor?: string; facets?: string[]; sort?: string[] };
type Facet = { field: string; values: { value: string; count: number }[] };
type Output = { hits: unknown[]; total: number; cursor?: string; facets?: Facet[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const call = meili(ctx);
  checkIndex(input.index);
  if (input.cursor !== undefined && !/^\d{1,9}$/.test(input.cursor)) throw fail("invalid_input", "cursor must be one a previous search answered");
  const offset = Number(input.cursor ?? 0);
  const limit = input.limit ?? 20;
  const body = await call("POST", `/indexes/${input.index}/search`, {
    q: input.q ?? "",
    filter: input.filter,
    limit,
    offset,
    facets: input.facets,
    sort: input.sort,
  });
  const hits: unknown[] = Array.isArray(body.hits) ? body.hits : [];
  const total = Number(body.estimatedTotalHits ?? body.totalHits ?? hits.length);
  const out: Output = { hits, total };
  if (hits.length > 0 && offset + hits.length < total) out.cursor = String(offset + hits.length);
  if (input.facets && body.facetDistribution) {
    out.facets = Object.entries(body.facetDistribution as Record<string, Record<string, number>>).map(([field, counts]) => ({
      field,
      values: Object.entries(counts).map(([value, count]) => ({ value, count })),
    }));
  }
  return out;
}
