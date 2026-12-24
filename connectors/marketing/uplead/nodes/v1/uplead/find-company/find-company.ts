// uplead/find-company@1: Reads a company by its domain or name; it takes a credit.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { domain?: string; name?: string };
type Output = {
  company: { id: string; name: string; domain: string; industry: string | null; employees: string | null; revenue: string | null; country: string | null; city: string | null; phone: string | null; linkedinUrl: string | null; logoUrl: string | null };
  creditsLeft: number | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.domain && !input.name) throw fail("invalid_input", "give domain or name");
  const { data } = await call(ctx, "POST", "/company-search", { json: { domain: input.domain, company: input.name } });
  const x = data.data;
  if (!x) throw fail("not_found", "UpLead does not know this company");
  return {
    company: {
      id: x.id, name: x.company_name ?? "", domain: x.domain ?? "", industry: x.industry || null, employees: x.employees || null, revenue: x.revenue || null, country: x.country || null,
      city: x.city || null, phone: x.phone_number || null, linkedinUrl: x.linkedin_url || null, logoUrl: x.logo || null,
    },
    creditsLeft: data.userInfo?.availableCredits ?? null,
  };
}
