// asana/add-comment@1: Comments on a task.
// Asana takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; text: string };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/tasks/${encodeURIComponent(input.taskId)}/stories`, { json: { data: { text: input.text } }, write: true });
  return { status: "created", id: data.data.gid };
}
