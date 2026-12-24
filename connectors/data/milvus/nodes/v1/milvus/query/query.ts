// milvus/query@1: The score is Milvus's distance: with COSINE and IP higher is nearer, with L2 lower is.
import { call, type Ctx, filterOf, fieldsOf } from "../lib/client.ts";

type Input = {
  collection: string;
  vector: number[];
  topK: number;
  filter?: Record<string, unknown>;
  fields?: string[];
};
type Output = { matches: { id: string; score: number; metadata: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { idField, vectorField, dbName } = fieldsOf(ctx);
  const { data } = await call(ctx, "POST", "/v2/vectordb/entities/search", {
    json: {
      dbName, collectionName: input.collection, data: [input.vector], annsField: vectorField, limit: input.topK,
      filter: filterOf(input.filter) || undefined, outputFields: input.fields ?? ["*"],
    },
  });
  return {
    matches: data.data.map(({ [idField]: key, [vectorField]: _vector, distance, ...metadata }: any) => ({ id: String(key), score: distance, metadata })),
  };
}
