// voyage/rerank@1: ranks documents by relevance to a query with a Voyage AI reranker (POST /v1/rerank), best first.
import { fail, positive, texts, voyage, type Ctx } from "../lib/client.ts";

type Input = { model: string; query: string; documents: string[]; topN?: number; truncation?: boolean };
type Output = { results: { index: number; score: number }[]; usage: { inputTokens: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const post = voyage(ctx);
  if (typeof input.model !== "string" || !input.model) throw fail("invalid_input", "model is required");
  if (typeof input.query !== "string" || !input.query) throw fail("invalid_input", "query must be a non-empty string");
  const documents = texts(input.documents, "documents", false);
  positive(input.topN, "topN");
  const res = await post("/v1/rerank", {
    model: input.model,
    query: input.query,
    documents,
    top_k: input.topN,
    truncation: input.truncation,
  });
  return {
    results: res.data.map((r: any) => ({ index: Number(r.index), score: Number(r.relevance_score) })),
    usage: { inputTokens: Number(res.usage?.total_tokens ?? 0) },
  };
}
