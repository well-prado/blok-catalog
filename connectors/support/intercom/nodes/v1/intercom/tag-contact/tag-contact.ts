// intercom/tag-contact@1: Puts a tag on a contact, making the tag when it is new.
import { call, type Ctx, pathId } from "../lib/client.ts";

type Input = { contactId: string; tag: string };
type Output = { tagId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const contact = pathId(input.contactId);
  const { data } = await call(ctx, "POST", "/tags", { json: { name: input.tag } });
  await call(ctx, "POST", `/contacts/${contact}/tags`, { json: { id: data.id } });
  return { tagId: String(data.id) };
}
