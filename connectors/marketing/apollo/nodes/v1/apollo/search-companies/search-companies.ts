// apollo/search-companies@1: Finds companies by place, size, name and subject. Spends a credit a page.
import { call, type Ctx, companyOf } from "../lib/client.ts";

type Input = {
  name?: string;
  keywords?: string[];
  domains?: string[];
  locations?: string[];
  employees?: string[];
  page?: number;
  limit?: number;
};
type Output = {
  companies: { id: string; name: string; domain: string | null; website: string | null; linkedinUrl: string | null; phone: string | null; foundedYear: number | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/mixed_companies/search", {
    query: {
      q_organization_name: input.name, "q_organization_keyword_tags[]": input.keywords, "q_organization_domains_list[]": input.domains, "organization_locations[]": input.locations,
      "organization_num_employees_ranges[]": input.employees, page: input.page, per_page: input.limit,
    },
  });
  return { companies: data.organizations.map(companyOf), total: data.pagination?.total_entries ?? data.organizations.length };
}
