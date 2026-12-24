// notion/add-comment@1: Comments on a page, or answers a comment thread.
// Notion takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { pageId?: string; discussionId?: string; text: string };
type Output = { status: "created" | "maybe_created"; commentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if ((input.pageId === undefined) === (input.discussionId === undefined)) throw fail("invalid_input", "give pageId or discussionId, one of them");
  const { data } = await call(ctx, "POST", "/v1/comments", {
    json: {
      parent: input.pageId === undefined ? undefined : { page_id: input.pageId }, discussion_id: input.discussionId,
      rich_text: [{ type: "text", text: { content: input.text } }],
    },
    write: true,
  });
  return { status: "created", commentId: data.id };
}
