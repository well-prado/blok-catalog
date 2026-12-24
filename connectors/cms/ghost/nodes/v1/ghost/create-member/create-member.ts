// ghost/create-member@1: Adds a member to the newsletter; an address that is there is invalid_input, in Ghost's
// words.
// Ghost takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string; name?: string; labels?: string[]; note?: string };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/ghost/api/admin/members/", { json: { members: [{ email: input.email, name: input.name, labels: input.labels, note: input.note }] }, write: true });
  return { status: "created", id: data.members[0].id };
}
