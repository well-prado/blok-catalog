// highlevel/upsert-contact@1: Creates a contact, or updates the one with the same email or phone (by the
// location's duplicate setting).
import { call, connection, fail, type Ctx } from "../lib/client.ts";

type Input = {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  source?: string;
  tags?: string[];
  customFields?: { id: string; value: unknown }[];
};
type Output = { id: string; created: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.phone) throw fail("invalid_input", "give an email or a phone: HighLevel matches the contact by them");
  const { customFields, ...contact } = input;
  const { data } = await call(ctx, "POST", "/contacts/upsert", {
    json: {
      ...contact, locationId: connection(ctx).locationId,
      customFields: customFields?.map((f) => ({ id: f.id, fieldValue: f.value })),
    },
  });
  return { id: data.contact.id, created: data.new === true };
}
