// mailchimp/get-member@1: Reads a member's status, fields and tags by address.
import { call, type Ctx, memberPath } from "../lib/client.ts";

type Input = { listId: string; email: string };
type Output = { id: string; memberStatus: string; mergeFields: unknown; tags: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", memberPath(input.listId, input.email));
  return { id: data.id, memberStatus: data.status, mergeFields: data.merge_fields ?? {}, tags: (data.tags ?? []).map((t: any) => t.name) };
}
