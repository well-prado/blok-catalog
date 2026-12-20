// openai/embed@1: OpenAI Embeddings (POST {apiBase}/embeddings) for one text or a list, on OpenAI or any
// OpenAI-compatible provider; implements llm/embed@1. The key comes only from the step's `openai` connection. Nothing
// changes outside the call.
import { type Ctx, fail, post } from "../lib/client.ts";

type Input = { model: string; input?: string | string[]; inputs?: string[]; dimensions?: number };
type Output = { vectors: number[][]; usage: { inputTokens: number; input: number } };

const TIMEOUT_MS = 120_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const texts = input.input ?? input.inputs;
  if (texts === undefined) throw fail("invalid_input", "give input (a text or a list) or inputs (a list)");
  const res = await post(ctx, "/embeddings", { model: input.model, input: texts, dimensions: input.dimensions, encoding_format: "float" }, TIMEOUT_MS);
  const vectors: number[][] = [];
  for (const item of res.data ?? []) vectors[item.index] = item.embedding;
  const tokens = res.usage?.prompt_tokens ?? 0;
  return { vectors, usage: { inputTokens: tokens, input: tokens } };
}
