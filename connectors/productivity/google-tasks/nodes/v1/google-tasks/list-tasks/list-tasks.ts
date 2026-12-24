// google-tasks/list-tasks@1: Lists a list's tasks, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { listId?: string; includeDone?: boolean; limit?: number; cursor?: string };
type Output = {
  tasks: { id: string; title: string; notes: string; done: boolean; dueOn: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/tasks/v1/lists/${encodeURIComponent(input.listId ?? "@default")}/tasks`, {
    query: { maxResults: input.limit ?? 50, pageToken: input.cursor, showCompleted: input.includeDone ?? false, showHidden: input.includeDone },
  });
  const tasks = (data.items ?? []).map((t: any) => ({
    id: t.id, title: t.title ?? "", notes: t.notes ?? "", done: t.status === "completed", dueOn: t.due?.slice(0, 10) ?? null,
  }));
  return { tasks, cursor: data.nextPageToken ?? null };
}
