// algolia/search@1 (implements search/query@1): POST /1/indexes/{index}/query with query, filters, hitsPerPage, page
// and facets. The cursor is the next page number; the last page answers none. Hits come back without Algolia's
// _highlightResult, _snippetResult and _rankingInfo.
import { algolia, fail, indexPath, type Ctx } from "../lib/client.ts";

type Input = { index: string; q?: string; filter?: string; limit?: number; cursor?: string; facets?: string[] };
type Facet = { field: string; values: { value: string; count: number }[] };
type Output = { hits: unknown[]; total: number; cursor?: string; facets?: Facet[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const call = algolia(ctx, "read");
  if (input.cursor !== undefined && !/^\d{1,4}$/.test(input.cursor)) throw fail("invalid_input", "cursor must be one a previous search answered");
  const page = Number(input.cursor ?? 0);
  const body = await call(`${indexPath(input.index)}/query`, {
    query: input.q ?? "",
    filters: input.filter,
    hitsPerPage: input.limit ?? 20,
    page,
    facets: input.facets,
  });
  const hits = (body.hits ?? []).map(({ _highlightResult, _snippetResult, _rankingInfo, ...doc }: any) => doc);
  const out: Output = { hits, total: Number(body.nbHits ?? hits.length) };
  if (page + 1 < Number(body.nbPages ?? 0)) out.cursor = String(page + 1);
  if (input.facets && body.facets) {
    out.facets = Object.entries(body.facets as Record<string, Record<string, number>>).map(([field, counts]) => ({
      field,
      values: Object.entries(counts).map(([value, count]) => ({ value, count })),
    }));
  }
  return out;
}
