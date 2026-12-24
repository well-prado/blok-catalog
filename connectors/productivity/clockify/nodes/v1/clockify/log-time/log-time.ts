// clockify/log-time@1: Creates a time entry for the key's user; without an end, it starts a timer.
// Clockify takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, workspace } from "../lib/client.ts";

type Input = {
  start: string;
  end?: string;
  description?: string;
  projectId?: string;
  taskId?: string;
  tagIds?: string[];
  billable?: boolean;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `${workspace(ctx)}/time-entries`, { json: input, write: true });
  return { status: "created", id: data.id };
}
