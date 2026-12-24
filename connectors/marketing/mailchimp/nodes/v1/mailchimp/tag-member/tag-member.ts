// mailchimp/tag-member@1: Adds and removes a member's tags. Repeating it changes nothing.
import { call, fail, type Ctx, memberPath } from "../lib/client.ts";

type Input = { listId: string; email: string; add?: string[]; remove?: string[] };
type Output = { email: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const tags = [
    ...(input.add ?? []).map((name) => ({ name, status: "active" })),
    ...(input.remove ?? []).map((name) => ({ name, status: "inactive" })),
  ];
  if (!tags.length) throw fail("invalid_input", "give tags to add or to remove");
  await call(ctx, "POST", `${memberPath(input.listId, input.email)}/tags`, { json: { tags } });
  return { email: input.email };
}
