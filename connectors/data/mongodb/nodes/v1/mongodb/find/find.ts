// mongodb/find@1: finds documents in a collection. Filter, projection and sort arrive in Extended JSON; the documents
// leave in relaxed Extended JSON. A read: it changes nothing, so a replayed step simply reads again.
import { EJSON, database, failure, type Ctx } from "../lib/mongodb";

type Input = { collection: string; filter?: object; projection?: object; sort?: object; limit?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<{ docs: unknown[] }> {
  const collection = database(ctx).collection(input.collection);
  try {
    const docs = await collection
      .find(EJSON.deserialize(input.filter ?? {}), {
        projection: input.projection && EJSON.deserialize(input.projection),
        sort: input.sort as Record<string, 1 | -1> | undefined,
        limit: input.limit ?? 100,
      })
      .toArray();
    return { docs: docs.map((d) => EJSON.serialize(d)) };
  } catch (e) {
    throw failure(e, ctx);
  }
}
