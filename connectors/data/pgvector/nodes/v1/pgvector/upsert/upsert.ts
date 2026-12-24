// pgvector/upsert@1 (vector/upsert@1): INSERT .. ON CONFLICT (id) DO UPDATE, one statement for all the items. Safe to
// repeat: the same id gets the same row.
import { tableOf, transaction, type Ctx } from "../lib/pg.ts";

type Item = { id: string; vector: number[]; metadata?: Record<string, unknown> };

export default async function execute(input: { collection: string; items: Item[] }, ctx: Ctx): Promise<{ upserted: number }> {
  const table = tableOf(input.collection);
  await transaction(ctx, "READ WRITE", (run) =>
    run(
      `INSERT INTO ${table} (id, embedding, metadata)
       SELECT x->>'id', (x->>'vector')::vector, COALESCE(x->'metadata', '{}'::jsonb) FROM jsonb_array_elements($1::text::jsonb) x
       ON CONFLICT (id) DO UPDATE SET embedding = excluded.embedding, metadata = excluded.metadata`,
      [JSON.stringify(input.items)],
    ),
  );
  return { upserted: input.items.length };
}
