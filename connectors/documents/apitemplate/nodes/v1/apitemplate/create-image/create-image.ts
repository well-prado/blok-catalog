// apitemplate/create-image@1: Makes an image from a template, with its layers changed.
import { call, type Ctx } from "../lib/client.ts";

type Input = { templateId: string; overrides: Record<string, unknown>[] };
type Output = { url: string; pngUrl: string | null; ref: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/create-image", { query: { template_id: input.templateId }, json: { overrides: input.overrides } });
  return { url: data.download_url, pngUrl: data.download_url_png ?? null, ref: data.transaction_ref };
}
