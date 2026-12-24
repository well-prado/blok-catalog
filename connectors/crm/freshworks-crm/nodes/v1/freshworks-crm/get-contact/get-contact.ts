// freshworks-crm/get-contact@1: Reads a contact.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = { contactId: string };
type Output = {
  contact: { contactId: string; firstName: string | null; lastName: string | null; name: string; email: string | null; mobile: string | null; phone: string | null; jobTitle: string | null; score: number | null; updatedAt: string | null; customFields: unknown };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/contacts/${encodeURIComponent(input.contactId)}`);
  return { contact: contactOf(data.contact) };
}
