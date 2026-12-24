// emelia/add-to-campaign@1: Puts a contact straight in a campaign, which then writes to them.
// Emelia takes no idempotency key, so a step that has started before does nothing and answers maybe_added.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  campaignId: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  linkedinUrl?: string;
  phone?: string;
};
type Output = { status: "added" | "maybe_added"; contactId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_added" };
  if (!input.email && !input.linkedinUrl) throw fail("invalid_input", "give an email or a linkedinUrl");
  const { data } = await call(ctx, "POST", "/advanced/campaign/contacts", {
    json: { id: input.campaignId, contact: { email: input.email, linkedinUrlProfile: input.linkedinUrl, firstName: input.firstName, lastName: input.lastName, phone: input.phone } },
    write: true,
  });
  return { status: "added", contactId: data.contactId };
}
