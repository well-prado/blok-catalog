// keap/upsert-contact@1: Keap looks for the address first, so a repeat updates the same contact.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  jobTitle?: string;
  company?: string;
  customFields?: { id: string; content: unknown }[];
};
type Output = {
  contact: { id: string; email: string | null; firstName: string; lastName: string; phone: string | null; tagIds: string[] };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/contacts", {
    query: { duplicate_option: "Email" },
    json: {
      email_addresses: [{ email: input.email, field: "EMAIL1" }], given_name: input.firstName, family_name: input.lastName, phone_numbers: input.phone ? [{ number: input.phone, field: "PHONE1" }] : undefined,
      job_title: input.jobTitle, company: input.company ? { company_name: input.company } : undefined, custom_fields: input.customFields,
    },
  });
  return { contact: contactOf(data) };
}
