// msgraph/list-todos@1: Lists the tasks of a To Do list, a page at a time.
import { graph, mailbox, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { user?: string; listId?: string; openOnly?: boolean; limit?: number; cursor?: string };
type Output = {
  todos: { id: string; title: string; notes: string; status: string; important: boolean; dueAt: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const task = (t: any) => ({
    id: t.id, title: t.title ?? "", notes: t.body?.content ?? "", status: t.status, important: t.importance === "high", dueAt: t.dueDateTime?.dateTime ?? null,
  });
  const q = new URLSearchParams({ $top: String(input.limit ?? 25) });
  if (input.openOnly) q.set("$filter", "status ne 'completed'");
  const first = `${mailbox(ctx, input.user)}/todo/lists/${encodeURIComponent(input.listId ?? "tasks")}/tasks?${q}`;
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, first));
  return { todos: body.value.map(task), cursor: nextPage(body) };
}
