// qdrant/query@1: the topK points nearest a vector in a Qdrant collection (POST /collections/{collection}/points/query),
// optionally only those whose payload equals a filter. Answers each point's own string id (the _blokId qdrant/upsert@1
// kept, else Qdrant's id as a string), its score and its metadata. A read: it changes nothing.
import { checkVector, fail, ID_KEY, qdrant, toFilter, toMetadata, type Ctx, type Metadata, type Scalar } from "../lib/client.ts";

type Input = {
  collection: string;
  vector: number[];
  topK: number;
  filter?: Record<string, Scalar | string[]>;
  using?: string;
  scoreThreshold?: number;
};
type Output = { matches: { id: string; score: number; metadata: Metadata }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const call = qdrant(ctx);
  if (!input.collection) throw fail("invalid_input", "collection is required");
  const vector = checkVector(input.vector, "vector");
  if (!Number.isInteger(input.topK) || input.topK < 1 || input.topK > 1000) throw fail("invalid_input", "topK must be an integer from 1 to 1000");
  const result = await call("POST", `/collections/${encodeURIComponent(input.collection)}/points/query`, {
    query: vector,
    limit: input.topK,
    filter: toFilter(input.filter),
    using: input.using,
    score_threshold: input.scoreThreshold,
    with_payload: true,
  });
  const points: any[] = Array.isArray(result?.points) ? result.points : [];
  return {
    matches: points.map((p) => ({
      id: typeof p?.payload?.[ID_KEY] === "string" ? p.payload[ID_KEY] : String(p.id),
      score: Number(p.score),
      metadata: toMetadata(p.payload),
    })),
  };
}
