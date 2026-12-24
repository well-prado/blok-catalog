// hubspot/search-objects@1: Finds objects by text or by their properties, one page at a time.
import { call, type Ctx, objectOf } from "../lib/client.ts";

type Input = {
  objectType: string;
  query?: string;
  filters?: { property: string; operator: "EQ" | "NEQ" | "LT" | "LTE" | "GT" | "GTE" | "BETWEEN" | "IN" | "NOT_IN" | "HAS_PROPERTY" | "NOT_HAS_PROPERTY" | "CONTAINS_TOKEN" | "NOT_CONTAINS_TOKEN"; value?: string; highValue?: string; values?: string[] }[];
  properties?: string[];
  sortBy?: string;
  descending?: boolean;
  limit?: number;
  after?: string;
};
type Output = {
  total: number;
  objects: { id: string; properties: unknown; createdAt: string; updatedAt: string; archived: boolean }[];
  nextAfter: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const filters = input.filters?.map(({ property, ...f }) => ({ propertyName: property, ...f }));
  const { data } = await call(ctx, "POST", `/crm/v3/objects/${input.objectType}/search`, {
    json: {
      query: input.query, filterGroups: filters?.length ? [{ filters }] : undefined, properties: input.properties, limit: input.limit ?? 100, after: input.after,
      sorts: input.sortBy ? [{ propertyName: input.sortBy, direction: input.descending ? "DESCENDING" : "ASCENDING" }] : undefined,
    },
  });
  return { total: data.total, objects: data.results.map(objectOf), nextAfter: data.paging?.next?.after ?? null };
}
