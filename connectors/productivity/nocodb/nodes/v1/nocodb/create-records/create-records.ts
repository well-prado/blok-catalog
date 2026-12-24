// nocodb/create-records@1: Creates up to 10 records.
import { call, type Ctx, table, record } from "../lib/client.ts";

type Input = { baseId: string; tableId: string; records: Record<string, unknown>[] };
type Output = { records: { id: string; fields: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const headers: Record<string, string> = ctx.stepKey ? { "idempotency-key": ctx.stepKey } : {};
  const { data } = await call(ctx, "POST", table(input), { headers, json: input.records.map((fields) => ({ fields })) });
  return { records: data.records.map(record) };
}
