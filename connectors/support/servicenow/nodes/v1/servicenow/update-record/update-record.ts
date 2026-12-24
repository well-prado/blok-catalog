// servicenow/update-record@1: Changes a record's columns by sys_id. Repeating it writes the same values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = { table?: string; id: string; fields: Record<string, unknown> };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/api/now/table/${input.table ?? "incident"}/${encodeURIComponent(input.id)}`, { json: input.fields });
  return { id: data.result.sys_id };
}
