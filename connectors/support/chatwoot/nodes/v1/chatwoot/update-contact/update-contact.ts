// chatwoot/update-contact@1: Changes the fields given of a contact.
import { call, type Ctx, contactOf, contactBody } from "../lib/client.ts";

type Input = {
  contactId: number;
  name?: string;
  email?: string;
  phone?: string;
  identifier?: string;
  customAttributes?: Record<string, unknown>;
};
type Output = {
  contact: { id: number; name: string | null; email: string | null; phone: string | null; identifier: string | null; customAttributes: unknown; createdAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/contacts/${input.contactId}`, { json: contactBody(input) });
  return { contact: contactOf(data.payload) };
}
