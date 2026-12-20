// typesense/search@1 (implements search/query@1): GET /collections/{c}/documents/search. queryBy (the fields to search)
// is required by Typesense; an empty q is sent as *, every document. The cursor is the next page number; the last page
// answers none. hits are the documents as stored (no highlights).
import { collectionPath, fail, json, typesense, type Ctx } from "../lib/client.ts";

type Input = { index: string; q?: string; queryBy?: string; filter?: string; limit?: number; cursor?: string; facets?: string[]; sort?: string };
type Facet = { field: string; values: { value: string; count: number }[] };
type Output = { hits: unknown[]; total: number; cursor?: string; facets?: Facet[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const call = typesense(ctx);
  const q = input.q?.trim() ? input.q : "*";
  if (!input.queryBy) throw fail("invalid_input", "queryBy (the fields to search, e.g. title) is required by Typesense");
  if (input.cursor !== undefined && !/^[1-9]\d{0,8}$/.test(input.cursor)) throw fail("invalid_input", "cursor must be one a previous search answered");
  const page = Number(input.cursor ?? 1);
  const limit = input.limit ?? 20;
  const params = new URLSearchParams({ q });
  if (input.queryBy) params.set("query_by", input.queryBy);
  if (input.filter) params.set("filter_by", input.filter);
  params.set("per_page", String(limit));
  params.set("page", String(page));
  if (input.facets?.length) params.set("facet_by", input.facets.join(","));
  if (input.sort) params.set("sort_by", input.sort);
  const body = json(await call("GET", `${collectionPath(input.index)}/search?${params}`));
  const hits: unknown[] = (body.hits ?? []).map((h: any) => h.document);
  const total = Number(body.found ?? hits.length);
  const out: Output = { hits, total };
  if (hits.length > 0 && page * limit < total) out.cursor = String(page + 1);
  if (input.facets?.length) {
    out.facets = (body.facet_counts ?? []).map((f: any) => ({
      field: String(f.field_name),
      values: (f.counts ?? []).map((c: any) => ({ value: String(c.value), count: Number(c.count) })),
    }));
  }
  return out;
}
