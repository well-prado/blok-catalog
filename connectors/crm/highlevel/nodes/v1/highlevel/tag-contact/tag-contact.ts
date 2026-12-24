// highlevel/tag-contact@1: Puts tags on a contact, or takes them off. The other tags stay.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contactId: string; tags: string[]; remove?: boolean };
type Output = { tags: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, input.remove ? "DELETE" : "POST", `/contacts/${encodeURIComponent(input.contactId)}/tags`, { json: { tags: input.tags }, headers: { version: "2021-07-28" } });
  return { tags: data.tags ?? [] };
}
