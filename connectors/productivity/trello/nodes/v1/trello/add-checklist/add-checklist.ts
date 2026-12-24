// trello/add-checklist@1: Adds a checklist to a card, with its items.
// Trello takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { cardId: string; name: string; items: string[] };
type Output = { status: "created" | "maybe_created"; checklistId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/1/cards/${encodeURIComponent(input.cardId)}/checklists`, { json: { name: input.name }, write: true });
  for (const name of input.items) await call(ctx, "POST", `/1/checklists/${encodeURIComponent(data.id)}/checkItems`, { json: { name }, write: true });
  return { status: "created", checklistId: data.id };
}
