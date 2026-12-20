// algolia/index@1 (implements search/index@1): saves objects with one batch of updateObject (POST
// /1/indexes/{index}/batch): each document replaces the record with its objectID, or adds it. A document without
// objectID takes it from idField (default id), as a string. Algolia indexes asynchronously: the node answers the task id.
import { algolia, fail, indexPath, type Ctx } from "../lib/client.ts";

type Input = { index: string; documents: Record<string, unknown>[]; idField?: string };

export default async function execute(input: Input, ctx: Ctx) {
  const call = algolia(ctx, "write");
  const idField = input.idField ?? "id";
  const requests = input.documents.map((d, i) => {
    const id = d.objectID ?? d[idField];
    if ((typeof id !== "string" && typeof id !== "number") || id === "")
      throw fail("invalid_input", `document ${i} has neither objectID nor ${idField}`);
    return { action: "updateObject", body: { ...d, objectID: String(id) } };
  });
  const body = await call(`${indexPath(input.index)}/batch`, { requests });
  return { status: "enqueued" as const, taskId: String(body.taskID), count: requests.length };
}
