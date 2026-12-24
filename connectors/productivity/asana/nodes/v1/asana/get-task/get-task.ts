// asana/get-task@1: Reads a task, with its custom fields.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
type Output = {
  id: string;
  name: string;
  notes: string;
  completed: boolean;
  completedAt: string | null;
  dueOn: string | null;
  assignee: string | null;
  projects: string[];
  parentId: string | null;
  url: string;
  modifiedAt: string;
  customFields: { id: string; name: string; value: string | null }[];
};

const FIELDS =
  "name,notes,completed,completed_at,due_on,assignee.name,projects.name,parent,permalink_url,modified_at,custom_fields.name,custom_fields.display_value";
const taskOf = (t: any) => ({
  id: t.gid, name: t.name, notes: t.notes ?? "", completed: Boolean(t.completed), completedAt: t.completed_at ?? null, dueOn: t.due_on ?? null, assignee: t.assignee?.name ?? null,
  projects: (t.projects ?? []).map((p: any) => p.name), parentId: t.parent?.gid ?? null, url: t.permalink_url ?? "", modifiedAt: t.modified_at ?? "",
  customFields: (t.custom_fields ?? []).map((f: any) => ({ id: f.gid, name: f.name ?? "", value: f.display_value ?? null })),
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/tasks/${encodeURIComponent(input.taskId)}`, { query: { opt_fields: FIELDS } });
  return taskOf(data.data);
}
