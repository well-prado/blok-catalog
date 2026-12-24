// highlevel/create-task@1: Gives a teammate a task about a contact.
// HighLevel takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contactId: string; title: string; dueAt: string; body?: string; assignedTo?: string };
type Output = { status: "created" | "maybe_created"; taskId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/contacts/${encodeURIComponent(input.contactId)}/tasks`, {
    json: { title: input.title, body: input.body, dueDate: input.dueAt, completed: false, assignedTo: input.assignedTo }, headers: { version: "2021-07-28" }, write: true,
  });
  return { status: "created", taskId: data.task.id };
}
