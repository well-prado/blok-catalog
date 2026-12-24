// servicenow/query-records@1: Reads a table's records that match an encoded query.
import { call, type Ctx } from "../lib/client.ts";

type Input = { table?: string; query?: string; fields?: string[]; limit?: number; offset?: number };
type Output = { records: unknown[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `/api/now/table/${input.table ?? "incident"}`, {
    query: {
      sysparm_query: input.query, sysparm_fields: input.fields?.join(","), sysparm_limit: input.limit ?? 100, sysparm_offset: input.offset,
      sysparm_exclude_reference_link: true,
    },
  });
  return { records: data.result, total: Number(headers.get("x-total-count") ?? data.result.length) };
}
