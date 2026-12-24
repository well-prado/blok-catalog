// baserow/create-row@1: Creates a row.
// Baserow takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, rows } from "../lib/client.ts";

type Input = { tableId: number; fields: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: number; row?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", rows(input.tableId), { query: { user_field_names: true }, json: input.fields, write: true });
  return { status: "created", id: data.id, row: data };
}
