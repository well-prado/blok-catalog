// uplead/find-person@1: Reads somebody by their work address, or by name and company domain; it takes a credit.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { email?: string; firstName?: string; lastName?: string; domain?: string };
type Output = {
  id: string;
  firstName: string;
  lastName: string;
  title: string | null;
  email: string | null;
  emailStatus: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  creditsLeft: number | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !(input.firstName && input.lastName && input.domain)) throw fail("invalid_input", "give email, or firstName, lastName and domain");
  const { data } = await call(ctx, "POST", "/person-search", { json: { email: input.email, first_name: input.firstName, last_name: input.lastName, domain: input.domain } });
  const x = data.data;
  if (!x) throw fail("not_found", "UpLead does not know this person");
  return {
    id: x.id, firstName: x.first_name ?? "", lastName: x.last_name ?? "", title: x.title || null, email: x.email || null, emailStatus: x.email_status || null, phone: x.phone_number || null,
    linkedinUrl: x.linkedin_url || null, creditsLeft: data.userInfo?.availableCredits ?? null,
  };
}
