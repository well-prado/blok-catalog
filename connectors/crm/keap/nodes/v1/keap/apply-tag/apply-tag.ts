// keap/apply-tag@1: Puts a tag on contacts, or takes it off; a tag starts the automations that wait for it.
import { call, type Ctx } from "../lib/client.ts";

type Input = { tagId: string; contactIds: string[]; remove?: boolean };
type Output = { done: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/tags/${encodeURIComponent(input.tagId)}/contacts:${input.remove ? "removeTags" : "applyTags"}`, { json: { contact_ids: input.contactIds } });
  return { done: true };
}
