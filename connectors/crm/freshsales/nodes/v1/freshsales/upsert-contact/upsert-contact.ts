// freshsales/upsert-contact@1: Creates a contact, or updates the one with the same address.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  jobTitle?: string;
  customFields?: Record<string, unknown>;
};
type Output = {
  contact: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; jobTitle: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/contacts/upsert", {
    json: {
      unique_identifier: { emails: input.email },
      contact: { emails: input.email, first_name: input.firstName, last_name: input.lastName, mobile_number: input.phone, job_title: input.jobTitle, custom_field: input.customFields },
    },
  });
  return { contact: contactOf(data.contact) };
}
