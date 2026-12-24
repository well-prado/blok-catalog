// apify/list-items@1: Reads a dataset's rows: a run's results, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { datasetId: string; limit?: number; offset?: number; fields?: string[] };
type Output = { items: unknown[]; total: number | null; nextOffset: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const limit = input.limit ?? 100;
  const offset = input.offset ?? 0;
  const { data, headers } = await call(ctx, "GET", `/datasets/${encodeURIComponent(input.datasetId)}/items`, {
    query: { format: "json", limit, offset, fields: input.fields?.join(",") },
  });
  const total = headers.has("x-apify-pagination-total") ? Number(headers.get("x-apify-pagination-total")) : null;
  const next = offset + data.length;
  return { items: data, total, nextOffset: data.length < limit || next === total ? null : next };
}
