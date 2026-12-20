// mongodb/update-one@1: updates the first document a filter matches (or inserts one with upsert). MongoDB takes no
// idempotency key and an update such as $inc is not safe to repeat, so a step that has started before
// (ctx.stepStarts > 1) changes nothing and answers maybe_applied.
import { EJSON, database, failure, type Ctx } from "../lib/mongodb";

type Input = { collection: string; filter: object; update: object; upsert?: boolean };
type Output = { status: "applied" | "maybe_applied"; matched?: number; modified?: number; upsertedId?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const collection = database(ctx).collection(input.collection);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_applied" };
  try {
    const r = await collection.updateOne(EJSON.deserialize(input.filter), EJSON.deserialize(input.update), {
      upsert: input.upsert ?? false,
    });
    const out: Output = { status: "applied", matched: r.matchedCount, modified: r.modifiedCount };
    return r.upsertedId == null ? out : { ...out, upsertedId: EJSON.serialize(r.upsertedId) };
  } catch (e) {
    throw failure(e, ctx);
  }
}
