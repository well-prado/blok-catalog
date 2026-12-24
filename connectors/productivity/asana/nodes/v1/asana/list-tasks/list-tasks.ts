// asana/list-tasks@1: Lists a project's tasks, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { projectId: string; onlyOpen?: boolean; limit?: number; offset?: string };
type Output = {
  tasks: { id: string; name: string; completed: boolean; dueOn: string | null; url: string }[];
  offset: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/tasks", {
    query: {
      project: input.projectId, limit: input.limit ?? 50, offset: input.offset,
      completed_since: input.onlyOpen ? "now" : undefined, opt_fields: "name,completed,due_on,permalink_url",
    },
  });
  const tasks = data.data.map((t: any) => ({ id: t.gid, name: t.name, completed: t.completed === true, dueOn: t.due_on ?? null, url: t.permalink_url }));
  return { tasks, offset: data.next_page?.offset ?? null };
}
