// todoist/list-projects@1: Lists the projects.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number; cursor?: string };
type Output = {
  projects: { id: string; name: string; parentId: string | null; shared: boolean; inbox: boolean }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/projects", { query: { limit: input.limit ?? 100, cursor: input.cursor } });
  const projects = data.results.map((p: any) => ({ id: p.id, name: p.name, parentId: p.parent_id ?? null, shared: Boolean(p.is_shared), inbox: Boolean(p.inbox_project) }));
  return { projects, cursor: data.next_cursor ?? null };
}
