// activecampaign/tag-contact@1: Puts a tag on a contact; one it has already changes nothing.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contactId: string; tagId: string };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/3/contactTags", { json: { contactTag: { contact: input.contactId, tag: input.tagId } } });
  return { id: String(data.contactTag.id) };
}
