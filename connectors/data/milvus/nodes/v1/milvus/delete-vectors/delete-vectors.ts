// milvus/delete-vectors@1: Deletes vectors by id; one that is not there is no error.
import { call, type Ctx, filterOf, fieldsOf } from "../lib/client.ts";

type Input = { collection: string; ids: string[] };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { idField, dbName } = fieldsOf(ctx);
  await call(ctx, "POST", "/v2/vectordb/entities/delete", { json: { dbName, collectionName: input.collection, filter: filterOf({ [idField]: input.ids }) } });
  return { deleted: true };
}
