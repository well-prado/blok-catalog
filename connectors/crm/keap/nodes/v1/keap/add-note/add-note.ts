// keap/add-note@1: Writes a note on a contact.
// Keap takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  contactId: string;
  userId: string;
  text: string;
  title?: string;
  type?: "Appointment" | "Call" | "Email" | "Fax" | "Letter" | "Other";
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/contacts/${encodeURIComponent(input.contactId)}/notes`, {
    json: { user_id: input.userId, title: input.title, text: input.text, type: input.type }, write: true,
  });
  return { status: "created", id: String(data.id) };
}
