// chatwoot/create-contact@1: Creates a contact.
// Chatwoot takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, contactOf, contactBody } from "../lib/client.ts";

type Input = {
  name?: string;
  email?: string;
  phone?: string;
  identifier?: string;
  customAttributes?: Record<string, unknown>;
  inboxId?: number;
};
type Output = {
  status: "created" | "maybe_created";
  contact?: { id: number; name: string | null; email: string | null; phone: string | null; identifier: string | null; customAttributes: unknown; createdAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/contacts", { json: { ...contactBody(input), inbox_id: input.inboxId }, write: true });
  return { status: "created", contact: contactOf(data.payload.contact) };
}
