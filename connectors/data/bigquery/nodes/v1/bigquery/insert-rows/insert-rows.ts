// bigquery/insert-rows@1: Streams up to 500 rows into a table. Rows BigQuery refuses come back one by one; the
// good ones go in.
import { call, type Ctx, project } from "../lib/client.ts";

type Input = { dataset: string; table: string; rows: Record<string, unknown>[] };
type Output = { inserted: number; refused: { index: number; message: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `${project(ctx)}/datasets/${encodeURIComponent(input.dataset)}/tables/${encodeURIComponent(input.table)}/insertAll`;
  const rows = input.rows.map((json, i) => ({ insertId: ctx.stepKey ? `${ctx.stepKey.slice(-120)}:${i}` : undefined, json }));
  const { data } = await call(ctx, "POST", path, { json: { skipInvalidRows: true, rows } });
  const refused = (data.insertErrors ?? []).map((r: any) => ({ index: r.index, message: r.errors?.[0]?.message ?? "refused" }));
  return { inserted: input.rows.length - refused.length, refused };
}
