// clickup/get-task@1: Reads a task, with its custom fields.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
type Output = {
  id: string;
  name: string;
  description: string;
  taskStatus: string;
  priority: string | null;
  assignees: string[];
  tags: string[];
  dueDate: string | null;
  listId: string;
  parentId: string | null;
  url: string;
  updatedAt: string;
  customFields: { id: string; name: string; type: string; value: unknown }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: t } = await call(ctx, "GET", `/task/${encodeURIComponent(input.taskId)}`);
  return {
    id: t.id, name: t.name, description: t.text_content ?? "", taskStatus: t.status?.status ?? "", priority: t.priority?.priority ?? null, assignees: (t.assignees ?? []).map((u: any) => u.email ?? ""),
    tags: (t.tags ?? []).map((x: any) => x.name), dueDate: t.due_date ?? null, listId: t.list?.id ?? "", parentId: t.parent ?? null, url: t.url, updatedAt: t.date_updated ?? "",
    customFields: (t.custom_fields ?? []).map((f: any) => ({ id: f.id, name: f.name, type: f.type, value: f.value ?? null })),
  };
}
