// vero/edit-tags@1: Puts tags on a user and takes others off.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { userId: string; add?: string[]; remove?: string[] };
type Output = { status: "saved" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.add?.length && !input.remove?.length) throw fail("invalid_input", "give tags to add or to remove");
  await call(ctx, "PUT", "/users/tags/edit", { json: { id: input.userId, add: input.add ?? [], remove: input.remove ?? [] } });
  return { status: "saved" };
}
