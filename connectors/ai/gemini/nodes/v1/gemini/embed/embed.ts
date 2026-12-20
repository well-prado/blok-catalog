// gemini/embed@1: Gemini embeddings; implements llm/embed@1. One `text` is one embedContent call
// (POST {apiBase}/models/{model}:embedContent); a list of `inputs` is one batchEmbedContents call. The key comes only
// from the step's `gemini` connection. Nothing changes outside the call.
import { call, type Ctx, fail, modelPath } from "../lib/client";

type Input = { model: string; text?: string; inputs?: string[]; dimensions?: number };
type Output = { vector: number[]; vectors: number[][]; usage: { inputTokens: number; input: number } };

const TIMEOUT_MS = 120_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const model = modelPath(input.model);
  const request = (text: string) => ({ model, content: { parts: [{ text }] }, outputDimensionality: input.dimensions });
  let vectors: number[][];
  let tokens: unknown;
  if (input.text !== undefined) {
    const res = await call(ctx, model, "embedContent", request(input.text), TIMEOUT_MS);
    vectors = [res.embedding?.values ?? []];
    tokens = res.usageMetadata?.promptTokenCount;
  } else if (input.inputs?.length) {
    const res = await call(ctx, model, "batchEmbedContents", { requests: input.inputs.map(request) }, TIMEOUT_MS);
    vectors = (res.embeddings ?? []).map((e: any) => e?.values ?? []);
    tokens = res.usageMetadata?.promptTokenCount;
  } else throw fail("invalid_input", "give text or inputs (a list)");
  const count = typeof tokens === "number" ? tokens : 0;
  return { vector: vectors[0] ?? [], vectors, usage: { inputTokens: count, input: count } };
}
