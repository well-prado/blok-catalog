// freshworks-crm/create-note@1: Writes a note on a contact, a deal or an account.
// Freshworks CRM takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, targetOf } from "../lib/client.ts";

type Input = { text: string; contactId?: string; dealId?: string; accountId?: string };
type Output = { status: "created" | "maybe_created"; noteId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/notes", { json: { note: { description: input.text, ...targetOf(input) } }, write: true });
  return { status: "created", noteId: String(data.note.id) };
}
