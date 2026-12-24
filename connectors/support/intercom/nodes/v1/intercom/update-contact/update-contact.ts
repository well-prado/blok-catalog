// intercom/update-contact@1: Changes a contact. Only what is given changes.
import { call, type Ctx, pathId } from "../lib/client.ts";

type Input = {
  contactId: string;
  email?: string;
  name?: string;
  phone?: string;
  ownerId?: number;
  unsubscribed?: boolean;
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
  const path = `/contacts/${pathId(input.contactId)}`;
  const { data } = await call(ctx, "PUT", path, {
    json: { email: input.email, name: input.name, phone: input.phone, owner_id: input.ownerId, unsubscribed_from_emails: input.unsubscribed, custom_attributes: input.customAttributes },
  });
  return contactOf(data);
}
