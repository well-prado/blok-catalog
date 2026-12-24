// harvest/create-time-entry@1: Writes down hours spent on a project's task.
// Harvest takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, entryOf } from "../lib/client.ts";

type Input = { projectId: number; taskId: number; date: string; hours: number; notes?: string; userId?: number };
type Output = {
  status: "created" | "maybe_created";
  entry?: { id: number; date: string; hours: number; project: string; task: string; user: string; notes: string; running: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/time_entries", {
    json: { project_id: input.projectId, task_id: input.taskId, spent_date: input.date, hours: input.hours, notes: input.notes, user_id: input.userId }, write: true,
  });
  return { status: "created", entry: entryOf(data) };
}
