// freshworks-crm/upsert-contact@1: Creates a contact, or changes the one that has the same e-mail. Safe to repeat.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  lastName?: string;
  mobile?: string;
  phone?: string;
  jobTitle?: string;
  accountId?: string;
  customFields?: Record<string, unknown>;
};
type Output = {
  contact: { contactId: string; firstName: string | null; lastName: string | null; name: string; email: string | null; mobile: string | null; phone: string | null; jobTitle: string | null; score: number | null; updatedAt: string | null; customFields: unknown };
  created: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, status } = await call(ctx, "POST", "/api/contacts/upsert", {
    json: {
      unique_identifier: { emails: input.email },
      contact: {
        emails: input.email, first_name: input.firstName, last_name: input.lastName, mobile_number: input.mobile, work_number: input.phone, job_title: input.jobTitle,
        sales_accounts: input.accountId ? [{ id: input.accountId, is_primary: true }] : undefined, custom_field: input.customFields,
      },
    },
  });
  return { contact: contactOf(data.contact), created: status === 201 };
}
