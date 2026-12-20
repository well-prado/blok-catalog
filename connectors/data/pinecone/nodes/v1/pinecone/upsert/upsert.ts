// pinecone/upsert@1: writes vectors (id, values, metadata) into a Pinecone index (POST {indexHost}/vectors/upsert), in
// a namespace or the default one. Idempotent by id: the same id overwrites its vector, so a retried step writes the
// same thing again.
import { checkMetadata, checkVector, fail, namespaceOf, pinecone, type Ctx, type Metadata } from "../lib/client.ts";

type Item = { id: string; vector: number[]; metadata?: Metadata };
type Input = { items: Item[]; namespace?: string; collection?: string };
type Output = { upserted: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const post = pinecone(ctx);
  const namespace = namespaceOf(input);
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 1000)
    throw fail("invalid_input", "items must hold 1 to 1000 items");
  const seen = new Set<string>();
  const vectors = input.items.map((it, i) => {
    if (typeof it?.id !== "string" || !it.id || it.id.length > 512) throw fail("invalid_input", `items[${i}].id must be a string of 1 to 512 characters`);
    if (seen.has(it.id)) throw fail("invalid_input", `items[${i}].id "${it.id}" appears twice`);
    seen.add(it.id);
    const values = checkVector(it.vector, `items[${i}].vector`);
    const metadata = checkMetadata(it.metadata, `items[${i}].metadata`);
    return Object.keys(metadata).length ? { id: it.id, values, metadata } : { id: it.id, values };
  });
  const res = await post("/vectors/upsert", { vectors, ...(namespace ? { namespace } : {}) });
  return { upserted: typeof res.upsertedCount === "number" ? res.upsertedCount : vectors.length };
}
