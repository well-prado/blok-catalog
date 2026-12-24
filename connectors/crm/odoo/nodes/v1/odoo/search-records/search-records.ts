// odoo/search-records@1: Finds a model's records by an Odoo domain and reads their fields.
import { type Ctx, method } from "../lib/client.ts";

type Input = { model: string; domain?: unknown[]; fields: string[]; limit?: number; offset?: number; order?: string };
type Output = { records: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const records = await method(ctx, input.model, "search_read", {
    domain: input.domain ?? [], fields: input.fields, limit: input.limit ?? 100, offset: input.offset, order: input.order,
  });
  return { records };
}
