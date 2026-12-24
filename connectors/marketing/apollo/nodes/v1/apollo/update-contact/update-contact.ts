// apollo/update-contact@1: Changes the fields given of a contact. lists replaces the ones it is in.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  contactId: string;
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
  const { data } = await call(ctx, "PATCH", `/contacts/${encodeURIComponent(input.contactId)}`, {
    json: {
      first_name: input.firstName, last_name: input.lastName, email: input.email, title: input.title, organization_name: input.company, website_url: input.website, direct_phone: input.phone,
      label_names: input.lists, contact_stage_id: input.stageId, typed_custom_fields: input.customFields,
    },
  });
  return { contactId: data.contact.id };
}
