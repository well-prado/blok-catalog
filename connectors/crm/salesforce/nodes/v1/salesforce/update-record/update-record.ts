// salesforce/update-record@1: Changes fields of a record. Only what is given changes.
import { call, connection, type Ctx } from "../lib/salesforce.ts";

type Input = { sobject: string; recordId: string; fields: Record<string, unknown> };
type Output = { id: string };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "PATCH", `/services/data/${connection(ctx).version}/sobjects/${input.sobject}/${input.recordId}`, ERRORS, input.fields);
  return { id: input.recordId };
}
