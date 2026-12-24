// milvus/upsert@1: Writes vectors with their metadata by id; the same id again replaces it.
import { call, type Ctx, fieldsOf } from "../lib/client.ts";

type Input = { collection: string; items: { id: string; vector: number[]; metadata?: Record<string, unknown> }[] };
type Output = { upserted: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { idField, vectorField, dbName } = fieldsOf(ctx);
  const data = input.items.map((x) => ({ ...x.metadata, [idField]: x.id, [vectorField]: x.vector }));
  const res = await call(ctx, "POST", "/v2/vectordb/entities/upsert", { json: { dbName, collectionName: input.collection, data } });
  return { upserted: res.data.data.upsertCount };
}
