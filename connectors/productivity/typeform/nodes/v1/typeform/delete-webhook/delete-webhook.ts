// typeform/delete-webhook@1: Deletes a form's webhook by its tag.
import { call, type Ctx } from "../lib/client.ts";

type Input = { formId: string; tag: string };

export default async function execute(input: Input, ctx: Ctx): Promise<{ deleted: number }> {
  try {
    await call(ctx, "DELETE", `/forms/${encodeURIComponent(input.formId)}/webhooks/${encodeURIComponent(input.tag)}`);
    return { deleted: 1 };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: 0 };
    throw e;
  }
}
