// clickup/list-tasks@1: Lists a list's tasks, 100 a page.
import { call, type Ctx } from "../lib/client.ts";

type Input = { listId: string; page?: number; includeClosed?: boolean; updatedAfter?: number };
type Output = {
  tasks: { id: string; name: string; taskStatus: string; url: string; dueDate: string | null }[];
  lastPage: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/list/${encodeURIComponent(input.listId)}/task`, {
    query: { page: input.page ?? 0, include_closed: input.includeClosed, date_updated_gt: input.updatedAfter },
  });
  const tasks = (data.tasks ?? []).map((t: any) => ({ id: t.id, name: t.name, taskStatus: t.status?.status ?? "", url: t.url, dueDate: t.due_date ?? null }));
  return { tasks, lastPage: data.last_page ?? tasks.length < 100 };
}
