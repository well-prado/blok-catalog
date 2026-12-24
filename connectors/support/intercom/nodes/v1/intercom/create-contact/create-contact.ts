// intercom/create-contact@1: Creates a contact. Intercom keeps a user's email and external id unique, so a repeat
// is a conflict instead of a second one.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  email?: string;
  externalId?: string;
  name?: string;
  phone?: string;
  lead?: boolean;
  customAttributes?: Record<string, unknown>;
};
type Output = {
  contactId: string;
  externalId: string | null;
  email: string | null;
  name: string | null;
  phone: string | null;
  role: string;
  customAttributes: unknown;
  createdAt: number | null;
  lastSeenAt: number | null;
};

const contactOf = (c: any) => ({
  contactId: c.id, externalId: c.external_id ?? null, email: c.email ?? null, name: c.name ?? null, phone: c.phone ?? null, role: c.role ?? "", customAttributes: c.custom_attributes ?? {},
  createdAt: c.created_at ?? null, lastSeenAt: c.last_seen_at ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.externalId && !input.phone) throw fail("invalid_input", "give email, externalId or phone");
  const { data } = await call(ctx, "POST", "/contacts", {
    json: { role: input.lead ? "lead" : "user", email: input.email, external_id: input.externalId, name: input.name, phone: input.phone, custom_attributes: input.customAttributes },
  });
  return contactOf(data);
}
