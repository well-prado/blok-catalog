// asana/search-tasks@1: Finds a workspace's tasks by words, project, person or state, the last changed first.
// Asana answers 100 at most.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  workspaceId: string;
  text?: string;
  projectId?: string;
  assignee?: string;
  completed?: boolean;
  dueBefore?: string;
  modifiedAfter?: string;
  limit?: number;
};
type Output = {
  tasks: { id: string; name: string; notes: string; completed: boolean; completedAt: string | null; dueOn: string | null; assignee: string | null; projects: string[]; parentId: string | null; url: string; modifiedAt: string; customFields: { id: string; name: string; value: string | null }[] }[];
};

const FIELDS =
  "name,notes,completed,completed_at,due_on,assignee.name,projects.name,parent,permalink_url,modified_at,custom_fields.name,custom_fields.display_value";
const taskOf = (t: any) => ({
  id: t.gid, name: t.name, notes: t.notes ?? "", completed: Boolean(t.completed), completedAt: t.completed_at ?? null, dueOn: t.due_on ?? null, assignee: t.assignee?.name ?? null,
  projects: (t.projects ?? []).map((p: any) => p.name), parentId: t.parent?.gid ?? null, url: t.permalink_url ?? "", modifiedAt: t.modified_at ?? "",
  customFields: (t.custom_fields ?? []).map((f: any) => ({ id: f.gid, name: f.name ?? "", value: f.display_value ?? null })),
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/workspaces/${encodeURIComponent(input.workspaceId)}/tasks/search`, {
    query: {
      text: input.text, "projects.any": input.projectId, "assignee.any": input.assignee, completed: input.completed, "due_on.before": input.dueBefore, "modified_at.after": input.modifiedAfter,
      sort_by: "modified_at", limit: input.limit ?? 50, opt_fields: FIELDS,
    },
  });
  return { tasks: data.data.map(taskOf) };
}
