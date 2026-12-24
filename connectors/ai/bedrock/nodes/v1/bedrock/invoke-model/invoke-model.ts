// bedrock/invoke-model@1: Calls a model with its own request body: embeddings, images, or whatever Converse does
// not cover.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; body: Record<string, unknown> };
type Output = { body: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/model/${encodeURIComponent(input.model)}/invoke`, { json: input.body });
  return { body: data };
}
