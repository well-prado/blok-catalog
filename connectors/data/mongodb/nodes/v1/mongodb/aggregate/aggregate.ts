// mongodb/aggregate@1: aggregate, for reading only: a replayed step simply reads again.
import { EJSON, database, failure, type Ctx } from "../lib/mongodb";

type Input = { collection: string; pipeline: object[]; limit?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<{ docs: unknown[] }> {
  const collection = database(ctx).collection(input.collection);
  if (input.pipeline.some((stage) => "$out" in stage || "$merge" in stage))
    throw Object.assign(new Error("$out and $merge write to a collection; this node only reads"), { code: "invalid_input" });
  try {
    const docs = await collection.aggregate([...(EJSON.deserialize(input.pipeline as any) as object[]), { $limit: input.limit ?? 100 }]).toArray();
    return { docs: docs.map((d) => EJSON.serialize(d)) };
  } catch (e) {
    throw failure(e, ctx);
  }
}
