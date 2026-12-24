// facebook-pages/reply-comment@1: Answers a comment, or comments on a post, as the Page.
// the Facebook Graph API takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { objectId: string; message: string };
type Output = { status: "posted" | "maybe_posted"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.objectId)}/comments`, { json: { message: input.message }, write: true });
  return { status: "posted", id: data.id };
}
