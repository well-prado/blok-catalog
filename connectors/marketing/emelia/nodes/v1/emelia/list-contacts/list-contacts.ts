// emelia/list-contacts@1: Lists a list's contacts, or finds one by e-mail.
import { call, type Ctx } from "../lib/client.ts";

type Input = { listId: string; email?: string; search?: string; page?: number; limit?: number };
type Output = {
  contacts: { leadId: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null; linkedinUrl: string | null; jobTitle: string | null; company: string | null; contactStatus: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/lists/list/${encodeURIComponent(input.listId)}/rows`, { query: { email: input.email, search: input.search, page: input.page ?? 1, pageSize: input.limit ?? 50 } });
  const contacts = data.items.map((x: any) => ({
    leadId: x.id, firstName: x.firstName ?? null, lastName: x.lastName ?? null, email: x.email ?? null, phone: x.phone ?? null, linkedinUrl: x.linkedinUrlProfile ?? null, jobTitle: x.jobTitle ?? null,
    company: x.company?.companyName ?? null, contactStatus: x.status ?? null,
  }));
  return { contacts, total: data.total };
}
