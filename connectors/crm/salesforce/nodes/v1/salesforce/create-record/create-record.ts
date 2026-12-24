// salesforce/create-record@1: Creates a record of any object. With an external id, salesforce/upsert@1 never
// creates two.
// Salesforce takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, connection, type Ctx } from "../lib/salesforce.ts";

type Input = { sobject: string; fields: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: string };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { body } = await call(ctx, "POST", `/services/data/${connection(ctx).version}/sobjects/${input.sobject}`, ERRORS, input.fields);
  return { status: "created", id: body.id };
}
