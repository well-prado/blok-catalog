// reddit/comment@1: Comments on a post, or replies to a comment.
// Reddit takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { parentId: string; text: string };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/comment", { form: { api_type: "json", thing_id: input.parentId, text: input.text }, write: true });
  return { status: "created", id: data.json.data.things[0].data.name };
}
