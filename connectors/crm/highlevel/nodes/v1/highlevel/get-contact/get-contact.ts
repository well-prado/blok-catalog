// highlevel/get-contact@1: Reads a contact.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contactId: string };
type Output = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  companyName: string | null;
  source: string | null;
  tags: string[];
  assignedTo: string | null;
  dateAdded: string;
  customFields: { id: string; value: unknown }[];
};

const contactOf = (c: any) => ({
  id: c.id, firstName: c.firstName ?? "", lastName: c.lastName ?? "", email: c.email ?? null, phone: c.phone ?? null, companyName: c.companyName ?? null, source: c.source ?? null, tags: c.tags ?? [],
  assignedTo: c.assignedTo ?? null, dateAdded: c.dateAdded, customFields: (c.customFields ?? []).map((f: any) => ({ id: f.id, value: f.value ?? null })),
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/contacts/${encodeURIComponent(input.contactId)}`, { headers: { version: "2021-07-28" } });
  return contactOf(data.contact);
}
