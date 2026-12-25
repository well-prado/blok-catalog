// apollo/search-people@1: Finds people by role, place and company, without their e-mails: enrich-person gets
// those.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  titles?: string[];
  seniorities?: ("owner" | "founder" | "c_suite" | "partner" | "vp" | "head" | "director" | "manager" | "senior" | "entry" | "intern")[];
  keywords?: string;
  livesIn?: string[];
  domains?: string[];
  locations?: string[];
  employees?: string[];
  page?: number;
  limit?: number;
};
type Output = {
  people: { id: string; firstName: string; title: string | null; company: string | null; hasEmail: boolean }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/mixed_people/api_search", {
    query: {
      "person_titles[]": input.titles, "person_seniorities[]": input.seniorities, q_keywords: input.keywords, "person_locations[]": input.livesIn, "q_organization_domains_list[]": input.domains,
      "organization_locations[]": input.locations, "organization_num_employees_ranges[]": input.employees, page: input.page, per_page: input.limit,
    },
  });
  return {
    people: data.people.map((p: any) => ({ id: p.id, firstName: p.first_name ?? "", title: p.title ?? null, company: p.organization?.name ?? null, hasEmail: p.has_email === true })),
    total: data.total_entries ?? data.people.length,
  };
}
