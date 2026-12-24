// apollo/enrich-company@1: Gets a company's data by its domain. Spends a credit when it finds it.
import { call, type Ctx, companyOf } from "../lib/client.ts";

type Input = { domain: string };
type Output = {
  company: { id: string; name: string; domain: string | null; website: string | null; linkedinUrl: string | null; phone: string | null; foundedYear: number | null; industry: string | null; employees: number | null; city: string | null; country: string | null; description: string | null } | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/organizations/enrich", { query: { domain: input.domain } });
  const c = data?.organization;
  return {
    company: c
      ? { ...companyOf(c), industry: c.industry ?? null, employees: c.estimated_num_employees ?? null, city: c.city ?? null, country: c.country ?? null, description: c.short_description ?? null }
      : null,
  };
}
