// google-tasks/create-task@1: Creates a task in a list.
// the Google Tasks API takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { title: string; listId?: string; notes?: string; dueOn?: string };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/tasks/v1/lists/${encodeURIComponent(input.listId ?? "@default")}/tasks`, {
    json: { title: input.title, notes: input.notes, due: input.dueOn && `${input.dueOn}T00:00:00.000Z` },
    write: true,
  });
  return { status: "created", id: data.id };
}
