// mongodb/count-documents@1: countDocuments. A read: a replayed step simply counts again.
import { EJSON, database, failure, type Ctx } from "../lib/mongodb";

export default async function execute(input: { collection: string; filter?: object }, ctx: Ctx): Promise<{ count: number }> {
  const collection = database(ctx).collection(input.collection);
  try {
    return { count: await collection.countDocuments(EJSON.deserialize(input.filter ?? {})) };
  } catch (e) {
    throw failure(e, ctx);
  }
}
