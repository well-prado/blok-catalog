// meilisearch/delete@1 (implements search/delete@1): deletes documents by id (POST /indexes/{uid}/documents/delete-batch).
// Asynchronous like every Meilisearch write: the node answers the enqueued task id. An id that is not there is no error.
import { checkIndex, enqueued, meili, type Ctx } from "../lib/client.ts";

type Input = { index: string; ids: string[] };

export default async function execute(input: Input, ctx: Ctx) {
  const call = meili(ctx);
  checkIndex(input.index);
  const task = await call("POST", `/indexes/${input.index}/documents/delete-batch`, input.ids);
  return enqueued(task, input.ids.length);
}
