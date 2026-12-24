// affinity/add-to-list@1: Puts a person or an organization in a list.
// Affinity takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { listId: string; entityId: number };
type Output = { status: "created" | "maybe_created"; entryId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/lists/${encodeURIComponent(input.listId)}/list-entries`, { json: { entity_id: input.entityId }, write: true });
  return { status: "created", entryId: String(data.id) };
}
