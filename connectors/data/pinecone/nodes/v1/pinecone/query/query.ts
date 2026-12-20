// pinecone/query@1: the topK vectors nearest a vector in a Pinecone index (POST {indexHost}/query), in a namespace or
// the default one, optionally only those whose metadata equals a filter. Answers ids, scores and metadata. Reads only.
import { checkVector, fail, namespaceOf, pinecone, toFilter, toMetadata, type Ctx, type Metadata, type Scalar } from "../lib/client.ts";

type Input = { vector: number[]; topK: number; namespace?: string; collection?: string; filter?: Record<string, Scalar | string[]> };
type Output = { matches: { id: string; score: number; metadata: Metadata }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const post = pinecone(ctx);
  const namespace = namespaceOf(input);
  const vector = checkVector(input.vector, "vector");
  if (!Number.isInteger(input.topK) || input.topK < 1 || input.topK > 1000) throw fail("invalid_input", "topK must be an integer from 1 to 1000");
  const filter = toFilter(input.filter);
  const res = await post("/query", {
    ...(namespace ? { namespace } : {}),
    vector,
    topK: input.topK,
    ...(filter ? { filter } : {}),
    includeMetadata: true,
    includeValues: false,
  });
  const matches: any[] = Array.isArray(res.matches) ? res.matches : [];
  return { matches: matches.map((m) => ({ id: String(m.id), score: Number(m.score), metadata: toMetadata(m.metadata) })) };
}
