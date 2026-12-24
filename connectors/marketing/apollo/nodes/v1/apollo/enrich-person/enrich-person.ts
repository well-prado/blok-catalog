// apollo/enrich-person@1: Gets a person's e-mail, role and company. Spends credits when it finds something.
import { call, fail, type Ctx, personOf } from "../lib/client.ts";

type Input = {
  id?: string;
  email?: string;
  linkedinUrl?: string;
  name?: string;
  domain?: string;
  company?: string;
  personalEmails?: boolean;
};
type Output = {
  person: { id: string; name: string | null; title: string | null; email: string | null; emailStatus: string | null; linkedinUrl: string | null; city: string | null; country: string | null; company: string | null } | null;
  confidence: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.id && !input.email && !input.linkedinUrl && !(input.name && (input.domain || input.company)))
    throw fail("invalid_input", "give an id, an email, a linkedinUrl, or a name with a domain or company");
  const { data } = await call(ctx, "POST", "/people/match", {
    query: {
      id: input.id, email: input.email, linkedin_url: input.linkedinUrl, name: input.name, domain: input.domain, organization_name: input.company, reveal_personal_emails: input.personalEmails,
    },
  });
  const p = data.person;
  return p ? { person: personOf(p), confidence: p.match_confidence ?? null } : { person: null, confidence: null };
}
