// grist/list-records@1: Lists a table's records.
import { call, type Ctx, recordsPath } from "../lib/client.ts";

type Input = { docId: string; table: string; filter?: Record<string, unknown>; sort?: string; limit?: number };
type Output = { records: { id: number; fields: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", recordsPath(input), { query: { filter: input.filter && JSON.stringify(input.filter), sort: input.sort, limit: input.limit ?? 100 } });
  return { records: data.records.map((r: any) => ({ id: r.id, fields: r.fields })) };
}
