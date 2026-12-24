// clickup/add-comment@1: Comments on a task.
// ClickUp takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; text: string; notifyAll?: boolean };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/task/${encodeURIComponent(input.taskId)}/comment`, {
    json: { comment_text: input.text, notify_all: input.notifyAll ?? false },
    write: true,
  });
  return { status: "created", id: String(data.id) };
}
