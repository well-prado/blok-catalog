// apollo/save-contact@1: Creates a contact, or updates the one Apollo finds by e-mail, or by name and company. A
// field given overwrites the old one.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  firstName?: string;
  lastName?: string;
  email?: string;
  title?: string;
  company?: string;
  website?: string;
  phone?: string;
  lists?: string[];
  stageId?: string;
  customFields?: Record<string, unknown>;
};
type Output = { contactId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/contacts", {
    json: {
      first_name: input.firstName, last_name: input.lastName, email: input.email, title: input.title, organization_name: input.company, website_url: input.website, direct_phone: input.phone,
      label_names: input.lists, contact_stage_id: input.stageId, typed_custom_fields: input.customFields, run_dedupe: true,
    },
  });
  return { contactId: data.contact.id };
}
