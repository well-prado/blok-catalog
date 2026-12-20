// typesense/delete@1 (implements search/delete@1): DELETE /collections/{c}/documents?filter_by=id:[`a`,`b`]. Typesense
// deletes synchronously and answers how many documents went; an id that is not there is no error.
import { collectionPath, fail, json, typesense, type Ctx } from "../lib/client.ts";

type Input = { index: string; ids: string[] };

export default async function execute(input: Input, ctx: Ctx) {
  const call = typesense(ctx);
  if (input.ids.some((id) => id.includes("`"))) throw fail("invalid_input", "an id cannot hold a backtick");
  const filter = `id:[${input.ids.map((id) => `\`${id}\``).join(",")}]`;
  const body = json(await call("DELETE", `${collectionPath(input.index)}?${new URLSearchParams({ filter_by: filter })}`));
  return { status: "deleted" as const, count: Number(body.num_deleted ?? 0) };
}
