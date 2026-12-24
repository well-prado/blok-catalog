// salesforce/describe-object@1: Lists an object's fields: their names, types, and which are needed to create one.
import { call, connection, type Ctx } from "../lib/salesforce.ts";

type Input = { sobject: string };
type Output = {
  label: string;
  fields: { name: string; label: string; type: string; required: boolean; custom: boolean; externalId: boolean; options: string[]; referenceTo: string[] }[];
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await call(ctx, "GET", `/services/data/${connection(ctx).version}/sobjects/${input.sobject}/describe`, ERRORS);
  const fields = body.fields.map((f: any) => ({
    name: f.name, label: f.label ?? "", type: f.type, required: Boolean(f.createable && !f.nillable && !f.defaultedOnCreate), custom: Boolean(f.custom), externalId: Boolean(f.externalId),
    options: (f.picklistValues ?? []).filter((p: any) => p.active).map((p: any) => p.value), referenceTo: f.referenceTo ?? [],
  }));
  return { label: body.label ?? "", fields };
}
