// baserow/update-row@1: Changes a row's fields. Repeating it writes the same values again.
import { call, type Ctx, rows } from "../lib/client.ts";

type Input = { tableId: number; rowId: number; fields: Record<string, unknown> };
type Output = { row: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `${rows(input.tableId)}${input.rowId}/`, { query: { user_field_names: true }, json: input.fields });
  return { row: data };
}
