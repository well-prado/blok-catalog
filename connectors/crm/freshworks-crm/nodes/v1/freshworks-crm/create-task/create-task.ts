// freshworks-crm/create-task@1: Gives somebody a task about a contact, a deal or an account.
// Freshworks CRM takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, targetOf } from "../lib/client.ts";

type Input = {
  title: string;
  dueAt: string;
  ownerId: string;
  text?: string;
  contactId?: string;
  dealId?: string;
  accountId?: string;
};
type Output = { status: "created" | "maybe_created"; taskId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/tasks", {
    json: { task: { title: input.title, description: input.text, due_date: input.dueAt, owner_id: input.ownerId, ...targetOf(input) } },
    write: true,
  });
  return { status: "created", taskId: String(data.task.id) };
}
