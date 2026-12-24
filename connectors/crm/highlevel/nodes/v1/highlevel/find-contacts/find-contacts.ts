// highlevel/find-contacts@1: Finds the location's contacts by any of their text, or by a tag.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { query?: string; tag?: string; page?: number; limit?: number };
type Output = {
  contacts: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; companyName: string | null; source: string | null; tags: string[]; assignedTo: string | null; dateAdded: string; customFields: { id: string; value: unknown }[] }[];
  total: number;
};

const contactOf = (c: any) => ({
  id: c.id, firstName: c.firstName ?? "", lastName: c.lastName ?? "", email: c.email ?? null, phone: c.phone ?? null, companyName: c.companyName ?? null, source: c.source ?? null, tags: c.tags ?? [],
  assignedTo: c.assignedTo ?? null, dateAdded: c.dateAdded, customFields: (c.customFields ?? []).map((f: any) => ({ id: f.id, value: f.value ?? null })),
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const filters = input.tag ? [{ field: "tags", operator: "eq", value: [input.tag] }] : undefined;
  const { data } = await call(ctx, "POST", "/contacts/search", {
    json: { locationId: connection(ctx).locationId, query: input.query, filters, page: input.page ?? 1, pageLimit: input.limit ?? 20 }, headers: { version: "2021-07-28" },
  });
  return { contacts: data.contacts.map(contactOf), total: data.total ?? data.contacts.length };
}
