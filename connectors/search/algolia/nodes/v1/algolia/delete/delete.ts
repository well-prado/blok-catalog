// algolia/delete@1 (implements search/delete@1): deletes records by objectID with one batch of deleteObject (POST
// /1/indexes/{index}/batch). Asynchronous: the node answers the task id. An id that is not there is no error.
import { algolia, indexPath, type Ctx } from "../lib/client.ts";

type Input = { index: string; ids: string[] };

export default async function execute(input: Input, ctx: Ctx) {
  const call = algolia(ctx, "write");
  const requests = input.ids.map((objectID) => ({ action: "deleteObject", body: { objectID } }));
  const body = await call(`${indexPath(input.index)}/batch`, { requests });
  return { status: "enqueued" as const, taskId: String(body.taskID), count: requests.length };
}
