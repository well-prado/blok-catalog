// salesforce/delete-record@1: Sends a record to the recycle bin.
import { call, connection, type Ctx } from "../lib/salesforce.ts";

type Input = { sobject: string; recordId: string };
type Output = { deleted: boolean };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/services/data/${connection(ctx).version}/sobjects/${input.sobject}/${input.recordId}`, ERRORS);
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
