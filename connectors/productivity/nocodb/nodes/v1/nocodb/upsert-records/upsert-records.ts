// nocodb/upsert-records@1: Creates up to 10 records, or updates the ones whose merge fields match.
import { call, type Ctx, table, record } from "../lib/client.ts";

type Input = { baseId: string; tableId: string; records: Record<string, unknown>[]; mergeOn: string[] };
type Output = { records: { id: string; fields: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `${table(input)}/upsert`, {
    json: { fieldsToMergeOn: input.mergeOn, records: input.records.map((fields) => ({ fields })) },
  });
  return { records: data.records.map(record) };
}
