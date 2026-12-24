// intercom/find-contacts@1: Finds contacts by email, phone, your own id, or a query.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  email?: string;
  phone?: string;
  externalId?: string;
  query?: Record<string, unknown>;
  limit?: number;
  cursor?: string;
};
type Output = {
  contacts: { contactId: string; externalId: string | null; email: string | null; name: string | null; phone: string | null; role: string; customAttributes: unknown; createdAt: number | null; lastSeenAt: number | null }[];
  total: number;
  cursor: string | null;
};

const contactOf = (c: any) => ({
  contactId: c.id, externalId: c.external_id ?? null, email: c.email ?? null, name: c.name ?? null, phone: c.phone ?? null, role: c.role ?? "", customAttributes: c.custom_attributes ?? {},
  createdAt: c.created_at ?? null, lastSeenAt: c.last_seen_at ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const by = Object.entries({ email: input.email, phone: input.phone, external_id: input.externalId }).filter(([, v]) => v !== undefined);
  const filters = [...by.map(([field, value]) => ({ field, operator: "=", value })), ...(input.query ? [input.query] : [])];
  if (!filters.length) throw fail("invalid_input", "give email, phone, externalId or query");
  const { data } = await call(ctx, "POST", "/contacts/search", {
    json: { query: filters.length > 1 ? { operator: "AND", value: filters } : filters[0], pagination: { per_page: input.limit ?? 50, starting_after: input.cursor } },
  });
  return { contacts: data.data.map(contactOf), total: data.total_count ?? data.data.length, cursor: data.pages?.next?.starting_after ?? null };
}
