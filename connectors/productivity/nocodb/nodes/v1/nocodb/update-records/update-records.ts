// nocodb/update-records@1: Changes up to 10 records by id. Repeating it writes the same values again.
import { call, type Ctx, table, record } from "../lib/client.ts";

type Input = { baseId: string; tableId: string; records: { id: string; fields: Record<string, unknown> }[] };
type Output = { records: { id: string; fields: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", table(input), { json: input.records });
  return { records: data.records.map(record) };
}
