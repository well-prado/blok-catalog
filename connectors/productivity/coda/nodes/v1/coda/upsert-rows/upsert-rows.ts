// coda/upsert-rows@1: Adds rows, or updates the ones whose key columns are equal; repeating it changes nothing.
import { call, type Ctx, tablePath } from "../lib/client.ts";

type Input = { docId: string; table: string; rows: Record<string, unknown>[]; keyColumns: string[] };
type Output = { requestId: string; addedRowIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const rows = input.rows.map((row) => ({ cells: Object.entries(row).map(([column, value]) => ({ column, value })) }));
  const { data } = await call(ctx, "POST", tablePath(input), { json: { rows, keyColumns: input.keyColumns } });
  return { requestId: data.requestId, addedRowIds: data.addedRowIds ?? [] };
}
