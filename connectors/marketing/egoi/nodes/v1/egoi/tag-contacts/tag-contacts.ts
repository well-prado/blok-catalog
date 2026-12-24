// egoi/tag-contacts@1: Puts a tag on contacts of a list, or takes it off.
import { call, type Ctx } from "../lib/client.ts";

type Input = { listId: number; tagId: number; contactIds: string[]; remove?: boolean };
type Output = { accepted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/lists/${input.listId}/contacts/actions/${input.remove ? "detach-tag" : "attach-tag"}`, { json: { tag_id: input.tagId, contacts: input.contactIds } });
  return { accepted: true };
}
