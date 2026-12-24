// mongodb/delete-documents@1: deleteMany, or deleteOne with onlyFirst. deleteMany is safe to repeat: what is gone does
// not match again. deleteOne is not (it would take the next match), so a step that has started before deletes nothing.
import { EJSON, database, failure, type Ctx } from "../lib/mongodb";

type Input = { collection: string; filter: object; onlyFirst?: boolean; everything?: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<{ deleted: number }> {
  const collection = database(ctx).collection(input.collection);
  if (!Object.keys(input.filter).length && !input.everything && !input.onlyFirst)
    throw Object.assign(new Error("an empty filter deletes every document: give everything: true if that is meant"), { code: "invalid_input" });
  if (input.onlyFirst && (ctx.stepStarts ?? 1) > 1) return { deleted: 0 };
  try {
    const filter = EJSON.deserialize(input.filter);
    const r = await (input.onlyFirst ? collection.deleteOne(filter) : collection.deleteMany(filter));
    return { deleted: r.deletedCount };
  } catch (e) {
    throw failure(e, ctx);
  }
}
