// emelia/add-contact@1: Adds a contact to a list, or changes the one it already has; a running campaign of the
// list writes to them. Safe to repeat.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  listId: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  linkedinUrl?: string;
  phone?: string;
  jobTitle?: string;
  company?: string;
  fields?: Record<string, unknown>;
};
type Output = { leadId: string; updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.linkedinUrl) throw fail("invalid_input", "give an email or a linkedinUrl");
  const { data } = await call(ctx, "POST", `/lists/list/${encodeURIComponent(input.listId)}/contacts`, {
    query: { updateIfExists: true },
    json: {
      ...input.fields, email: input.email, firstName: input.firstName, lastName: input.lastName, linkedinUrlProfile: input.linkedinUrl, phone: input.phone, jobTitle: input.jobTitle, companyName: input.company,
    },
  });
  return { leadId: data.leadId, updated: data.updated || data.duplicate };
}
