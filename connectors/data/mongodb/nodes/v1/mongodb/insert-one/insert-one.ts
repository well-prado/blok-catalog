// mongodb/insert-one@1: inserts one document (Extended JSON). MongoDB takes no idempotency key, but _id is unique: with
// idempotent and no _id, the step key becomes the _id, so a replayed step finds its own document and answers inserted
// again. Otherwise a step that has started before (ctx.stepStarts > 1) inserts nothing and answers maybe_inserted.
import { MongoServerError } from "mongodb";
import { EJSON, database, failure, type Ctx } from "../lib/mongodb";

type Input = { collection: string; document: object; idempotent?: boolean };
type Output = { status: "inserted" | "maybe_inserted"; insertedId?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const collection = database(ctx).collection(input.collection);
  let doc: Record<string, unknown>;
  try {
    doc = EJSON.deserialize(input.document);
  } catch (e) {
    throw failure(e, ctx);
  }
  const key = input.idempotent && doc._id === undefined ? ctx.stepKey : null;
  if (!key && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_inserted" };
  if (key) doc._id = key;
  try {
    const { insertedId } = await collection.insertOne(doc);
    return { status: "inserted", insertedId: EJSON.serialize(insertedId) };
  } catch (e) {
    // The step key taken as _id: an earlier start of this step inserted it.
    if (key && e instanceof MongoServerError && e.code === 11000 && e.keyPattern?._id) return { status: "inserted", insertedId: key };
    throw failure(e, ctx);
  }
}
