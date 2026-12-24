// baserow/delete-row@1: Moves a row to the trash.
import { call, type Ctx, rows } from "../lib/client.ts";

type Input = { tableId: number; rowId: number };
type Output = { id: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `${rows(input.tableId)}${input.rowId}/`);
  return { id: input.rowId };
}
