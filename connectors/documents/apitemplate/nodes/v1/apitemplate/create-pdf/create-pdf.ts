// apitemplate/create-pdf@1: Makes a PDF from a template and its data.
import { call, type Ctx } from "../lib/client.ts";

type Input = { templateId: string; data: Record<string, unknown>; filename?: string; expirationMinutes?: number };
type Output = { url: string; ref: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/create-pdf", { query: { template_id: input.templateId, filename: input.filename, expiration: input.expirationMinutes }, json: input.data });
  return { url: data.download_url, ref: data.transaction_ref };
}
