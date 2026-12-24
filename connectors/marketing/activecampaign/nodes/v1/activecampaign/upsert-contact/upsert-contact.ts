// activecampaign/upsert-contact@1: Adds a contact, or updates the one with that address.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  fields?: { id: string; value: string }[];
};
type Output = { id: string; email: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const contact = { email: input.email, firstName: input.firstName, lastName: input.lastName, phone: input.phone, fieldValues: input.fields?.map((f) => ({ field: f.id, value: f.value })) };
  const { data } = await call(ctx, "POST", "/api/3/contact/sync", { json: { contact } });
  return { id: String(data.contact.id), email: data.contact.email };
}
