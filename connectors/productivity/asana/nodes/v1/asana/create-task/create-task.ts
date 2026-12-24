// asana/create-task@1: Creates a task in a project, or in a workspace.
// Asana takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  name: string;
  projectId?: string;
  workspaceId?: string;
  notes?: string;
  assignee?: string;
  dueOn?: string;
  customFields?: Record<string, unknown>;
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (!input.projectId && !input.workspaceId) throw fail("invalid_input", "give projectId or workspaceId");
  const { data } = await call(ctx, "POST", "/tasks", {
    json: {
      data: {
        name: input.name, notes: input.notes, assignee: input.assignee, due_on: input.dueOn, workspace: input.workspaceId,
        projects: input.projectId ? [input.projectId] : undefined, custom_fields: input.customFields,
      },
    },
    write: true,
  });
  return { status: "created", id: data.data.gid, url: data.data.permalink_url };
}
