// clickup/create-task@1: Creates a task in a list.
// ClickUp takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  listId: string;
  name: string;
  description?: string;
  markdown?: string;
  status?: string;
  priority?: number;
  assignees?: number[];
  tags?: string[];
  dueDate?: number;
  parent?: string;
  customFields?: { id: string; value: unknown }[];
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { listId, markdown, dueDate, customFields, ...rest } = input;
  const { data } = await call(ctx, "POST", `/list/${encodeURIComponent(listId)}/task`, {
    json: { ...rest, markdown_content: markdown, due_date: dueDate, custom_fields: customFields },
    write: true,
  });
  return { status: "created", id: data.id, url: data.url };
}
