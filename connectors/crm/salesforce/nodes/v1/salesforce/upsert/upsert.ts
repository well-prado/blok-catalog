// salesforce/upsert@1: creates or updates one record by an external id field
// (PATCH /services/data/vXX.X/sobjects/{sObject}/{externalIdField}/{value}): 201 created, 200 or 204 updated. Keyed
// by the external id, the same PATCH twice leaves one record, so a retried step is safe.
import { type Ctx, NAME, call, connection, fail } from "../lib/salesforce.ts";

type Input = { sobject: string; externalIdField: string; externalId: string; fields: Record<string, unknown> };
type Output = { status: "created" | "updated"; id: string | null };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { version } = connection(ctx);
  if (!NAME.test(input.sobject)) throw fail("invalid_input", `"${input.sobject}" is not an sObject API name`);
  if (!NAME.test(input.externalIdField)) throw fail("invalid_input", `"${input.externalIdField}" is not a field API name`);
  if (!input.externalId.trim()) throw fail("invalid_input", "externalId is blank");
  for (const k of Object.keys(input.fields)) if (!NAME.test(k)) throw fail("invalid_input", `"${k}" is not a field API name`);

  const path = `/services/data/${version}/sobjects/${input.sobject}/${input.externalIdField}/${encodeURIComponent(input.externalId)}`;
  const r = await call(ctx, "PATCH", path, ERRORS, input.fields);
  const id = typeof r.body?.id === "string" ? r.body.id : null;
  return { status: r.status === 201 || r.body?.created === true ? "created" : "updated", id };
}
