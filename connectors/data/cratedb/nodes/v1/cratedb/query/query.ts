// cratedb/query@1: Runs a SELECT and answers its rows by column.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { sql: string; args?: unknown[]; schema?: string };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!/^\s*(select|with|show|explain)\b/i.test(input.sql)) throw fail("invalid_input", "only a SELECT; execute writes");
  const { data } = await call(ctx, "POST", "/_sql", { json: { stmt: input.sql, args: input.args }, headers: input.schema ? { "default-schema": input.schema } : {} });
  return { rows: data.rows.map((r: unknown[]) => Object.fromEntries(data.cols.map((c: string, k: number) => [c, r[k]]))) };
}
