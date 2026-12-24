// mautic/update-contact@1: Changes a contact's fields. Repeating it writes the same values again.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = { contactId: number; tags?: string[]; fields?: Record<string, unknown> };
type Output = { id: number; email: string | null; firstName: string | null; lastName: string | null; points: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/api/contacts/${input.contactId}/edit`, { json: { ...input.fields, tags: input.tags } });
  return contactOf(data.contact);
}
