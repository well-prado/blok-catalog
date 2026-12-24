// crunchbase/search@1: Finds companies, people or rounds that match every filter.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  kind: "organizations" | "people" | "funding_rounds" | "acquisitions" | "investments" | "events" | "ipos" | "funds" | "jobs" | "locations" | "categories";
  fields: string[];
  filters?: { field: string; operator: string; values?: unknown[] }[];
  orderBy?: string;
  descending?: boolean;
  limit?: number;
  after?: string;
};
type Output = { items: { uuid: string; fields: unknown }[]; total: number | null; next: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const limit = input.limit ?? 100;
  const { data } = await call(ctx, "POST", `/searches/${input.kind}`, {
    json: {
      field_ids: input.fields, query: (input.filters ?? []).map((f) => ({ type: "predicate", field_id: f.field, operator_id: f.operator, values: f.values })),
      order: input.orderBy ? [{ field_id: input.orderBy, sort: input.descending ? "desc" : "asc" }] : undefined, limit, after_id: input.after,
    },
  });
  return {
    items: data.entities.map((x: any) => ({ uuid: x.uuid, fields: x.properties ?? {} })), total: data.count ?? null,
    next: data.entities.length < limit ? null : (data.entities.at(-1)?.uuid ?? null),
  };
}
