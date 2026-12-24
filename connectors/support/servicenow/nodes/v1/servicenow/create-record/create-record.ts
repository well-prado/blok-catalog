// servicenow/create-record@1: Creates a record in a table (incident by default).
// ServiceNow takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { table?: string; fields: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: string; number?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/api/now/table/${input.table ?? "incident"}`, { json: input.fields, write: true });
  return { status: "created", id: data.result.sys_id, number: data.result.number || undefined };
}
