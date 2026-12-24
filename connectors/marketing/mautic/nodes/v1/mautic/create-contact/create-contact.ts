// mautic/create-contact@1: Creates a contact.
// Mautic takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  company?: string;
  tags?: string[];
  fields?: Record<string, unknown>;
};
type Output = { status: "created" | "maybe_created"; id?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/contacts/new", {
    json: { ...input.fields, email: input.email, firstname: input.firstName, lastname: input.lastName, phone: input.phone, company: input.company, tags: input.tags },
    write: true,
  });
  return { status: "created", id: Number(data.contact.id) };
}
