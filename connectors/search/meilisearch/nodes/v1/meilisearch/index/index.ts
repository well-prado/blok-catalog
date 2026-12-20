// meilisearch/index@1 (implements search/index@1): adds or replaces documents (POST /indexes/{uid}/documents), or
// updates them field by field (mode update: PUT). Meilisearch indexes asynchronously: the node answers the enqueued
// task id; the documents are searchable once that task succeeds. A missing index is created by the task.
import { checkIndex, enqueued, meili, type Ctx } from "../lib/client.ts";

type Input = { index: string; documents: Record<string, unknown>[]; primaryKey?: string; mode?: "replace" | "update" };

export default async function execute(input: Input, ctx: Ctx) {
  const call = meili(ctx);
  checkIndex(input.index);
  const qs = input.primaryKey ? `?primaryKey=${encodeURIComponent(input.primaryKey)}` : "";
  const task = await call(input.mode === "update" ? "PUT" : "POST", `/indexes/${input.index}/documents${qs}`, input.documents);
  return enqueued(task, input.documents.length);
}
