// ollama/embed@1: Turns texts into embedding vectors on an Ollama server.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; inputs: string[]; dimensions?: number };
type Output = { vectors: number[][]; usage: { input: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/embed", { json: { model: input.model, input: input.inputs, dimensions: input.dimensions } });
  return { vectors: data.embeddings, usage: { input: data.prompt_eval_count ?? 0 } };
}
