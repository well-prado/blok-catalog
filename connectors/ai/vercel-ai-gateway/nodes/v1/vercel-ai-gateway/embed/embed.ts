// vercel-ai-gateway/embed@1: Turns texts into embedding vectors.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; inputs: string[]; dimensions?: number };
type Output = { vectors: number[][]; usage: { input: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/embeddings", { json: { model: input.model, input: input.inputs, dimensions: input.dimensions } });
  const vectors: number[][] = [];
  for (const item of data.data) vectors[item.index] = item.embedding;
  return { vectors, usage: { input: data.usage?.prompt_tokens ?? 0 } };
}
