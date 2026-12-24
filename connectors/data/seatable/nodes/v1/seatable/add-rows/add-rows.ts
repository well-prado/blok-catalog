// seatable/add-rows@1: Adds rows to a table.
// SeaTable takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { type Ctx, base } from "../lib/client.ts";

type Input = { table: string; rows: Record<string, unknown>[]; defaults?: boolean };
type Output = { status: "created" | "maybe_created"; ids?: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const data = await base(ctx, "POST", "/rows/", { json: { table_name: input.table, rows: input.rows, apply_default: input.defaults }, write: true });
  return { status: "created", ids: (data.row_ids ?? []).map((r: any) => r._id) };
}
