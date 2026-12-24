// asana/create-subtask@1: Adds a task under another.
// Asana takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { parentId: string; name: string; notes?: string; assignee?: string; dueOn?: string };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/tasks/${encodeURIComponent(input.parentId)}/subtasks`, {
    json: { data: { name: input.name, notes: input.notes, assignee: input.assignee, due_on: input.dueOn } }, write: true,
  });
  return { status: "created", id: data.data.gid, url: data.data.permalink_url };
}
