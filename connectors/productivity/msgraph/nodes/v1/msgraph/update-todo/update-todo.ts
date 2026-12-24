// msgraph/update-todo@1: Finishes a task, or changes its title or notes.
import { graph, mailbox, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user?: string; listId?: string; id: string; completed?: boolean; title?: string; notes?: string };
type Output = {
  todo: { id: string; title: string; notes: string; status: string; important: boolean; dueAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const task = (t: any) => ({
    id: t.id, title: t.title ?? "", notes: t.body?.content ?? "", status: t.status, important: t.importance === "high", dueAt: t.dueDateTime?.dateTime ?? null,
  });
  const { body } = await graph(ctx, "PATCH", `${mailbox(ctx, input.user)}/todo/lists/${encodeURIComponent(input.listId ?? "tasks")}/tasks/${encodeURIComponent(input.id)}`, {
    body: {
      title: input.title, body: input.notes === undefined ? undefined : { content: input.notes, contentType: "text" },
      status: input.completed === undefined ? undefined : input.completed ? "completed" : "notStarted",
    },
  });
  return { todo: task(body) };
}
