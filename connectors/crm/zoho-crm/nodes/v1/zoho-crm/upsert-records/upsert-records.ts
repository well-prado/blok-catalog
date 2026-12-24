// zoho-crm/upsert-records@1: Inserts or updates up to 100 records of a module, matched by its unique fields (Email
// for Leads and Contacts) or duplicateCheckFields. Each record answers for itself.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  module: string;
  records: Record<string, unknown>[];
  duplicateCheckFields?: string[];
  triggers?: ("approval" | "workflow" | "blueprint")[];
};
type Output = { results: { ok: boolean; id: string | null; action: string | null; code: string; message: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/crm/v8/${input.module}/upsert`, {
    json: { data: input.records, duplicate_check_fields: input.duplicateCheckFields, trigger: input.triggers },
  });
  const results = data.data.map((r: any) => ({
    ok: r.status === "success", id: r.details?.id ?? null, action: r.action ?? null, code: r.code, message: r.message,
  }));
  return { results };
}
