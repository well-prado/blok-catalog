// highlevel/add-note@1: Writes a note on a contact.
// HighLevel takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contactId: string; body: string; title?: string; userId?: string; pinned?: boolean };
type Output = { status: "created" | "maybe_created"; noteId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/contacts/${encodeURIComponent(input.contactId)}/notes`, { json: { body: input.body, title: input.title, userId: input.userId, pinned: input.pinned }, headers: { version: "2021-07-28" }, write: true });
  return { status: "created", noteId: data.note.id };
}
