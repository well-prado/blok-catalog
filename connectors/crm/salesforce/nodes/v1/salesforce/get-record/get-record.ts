// salesforce/get-record@1: Reads a record of any object, all its fields or only some.
import { call, connection, type Ctx } from "../lib/salesforce.ts";

type Input = { sobject: string; recordId: string; fields?: string[] };
type Output = { id: string; record: unknown };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const q = input.fields?.length ? `?fields=${encodeURIComponent(input.fields.join(","))}` : "";
  const { body } = await call(ctx, "GET", `/services/data/${connection(ctx).version}/sobjects/${input.sobject}/${input.recordId}${q}`, ERRORS);
  const { attributes: _, ...record } = body;
  return { id: record.Id ?? input.recordId, record };
}
