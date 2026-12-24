// msgraph/create-todo@1: Adds a task to a To Do list.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { graph, mailbox, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user?: string; listId?: string; title: string; notes?: string; dueDate?: string; important?: boolean };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { body } = await graph(ctx, "POST", `${mailbox(ctx, input.user)}/todo/lists/${encodeURIComponent(input.listId ?? "tasks")}/tasks`, {
    body: {
      title: input.title, body: input.notes === undefined ? undefined : { content: input.notes, contentType: "text" }, importance: input.important ? "high" : undefined,
      dueDateTime: input.dueDate ? { dateTime: `${input.dueDate}T00:00:00`, timeZone: "UTC" } : undefined,
    },
    maybe: "; the task may have been created",
  });
  return { status: "created", id: body.id };
}
