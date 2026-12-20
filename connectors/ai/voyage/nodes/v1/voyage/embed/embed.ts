// voyage/embed@1: Voyage AI embeddings (POST /v1/embeddings) for a list of texts, one vector per text in input order.
// inputType query|document makes Voyage add its retrieval prompt: embed chunks as document and questions as query.
import { fail, positive, texts, voyage, type Ctx } from "../lib/client.ts";

type Input = { model: string; inputs: string[]; dimensions?: number; inputType?: "query" | "document"; truncation?: boolean };
type Output = { vectors: number[][]; usage: { inputTokens: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const post = voyage(ctx);
  if (typeof input.model !== "string" || !input.model) throw fail("invalid_input", "model is required");
  const inputs = texts(input.inputs, "inputs", true);
  positive(input.dimensions, "dimensions");
  if (input.inputType !== undefined && input.inputType !== "query" && input.inputType !== "document")
    throw fail("invalid_input", "inputType must be query or document");
  const res = await post("/v1/embeddings", {
    model: input.model,
    input: inputs,
    input_type: input.inputType,
    output_dimension: input.dimensions,
    truncation: input.truncation,
  });
  const vectors: number[][] = [];
  for (const item of res.data) vectors[item.index] = item.embedding;
  if (vectors.length !== inputs.length || vectors.some((v) => !Array.isArray(v)))
    throw fail("upstream_unavailable", `Voyage AI answered ${res.data.length} vectors for ${inputs.length} inputs`);
  return { vectors, usage: { inputTokens: Number(res.usage?.total_tokens ?? 0) } };
}
