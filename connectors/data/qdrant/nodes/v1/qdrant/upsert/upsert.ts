// qdrant/upsert@1: writes points (vector + metadata as payload) into a Qdrant collection, PUT
// /collections/{collection}/points?wait=true. Idempotent by id: the same id overwrites its point, so a retried step
// writes the same thing again. A string id that is not a UUID maps to a fixed version 5 UUID (Qdrant takes only
// integers and UUIDs) and is kept in the payload under _blokId, which qdrant/query@1 answers as the id.
import { checkMetadata, checkVector, fail, ID_KEY, pointId, qdrant, type Ctx, type Metadata } from "../lib/client.ts";

type Item = { id: string; vector: number[]; metadata?: Metadata };
type Input = { collection: string; items: Item[]; using?: string };
type Output = { upserted: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const call = qdrant(ctx);
  if (!input.collection) throw fail("invalid_input", "collection is required");
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 1000)
    throw fail("invalid_input", "items must hold 1 to 1000 items");
  const seen = new Set<string>();
  const points = input.items.map((it, i) => {
    if (typeof it?.id !== "string" || !it.id) throw fail("invalid_input", `items[${i}].id must be a non-empty string`);
    if (seen.has(it.id)) throw fail("invalid_input", `items[${i}].id "${it.id}" appears twice`);
    seen.add(it.id);
    const vector = checkVector(it.vector, `items[${i}].vector`);
    const metadata = checkMetadata(it.metadata, `items[${i}].metadata`);
    if (ID_KEY in metadata) throw fail("invalid_input", `items[${i}].metadata.${ID_KEY} is reserved for the item's id`);
    return { id: pointId(it.id), vector: input.using ? { [input.using]: vector } : vector, payload: { ...metadata, [ID_KEY]: it.id } };
  });
  await call("PUT", `/collections/${encodeURIComponent(input.collection)}/points?wait=true`, { points });
  return { upserted: points.length };
}
