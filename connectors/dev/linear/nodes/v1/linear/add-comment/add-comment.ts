// linear/add-comment@1: Comments on an issue, or answers a comment.
// Linear takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { gql, fail, type Ctx, issueId } from "../lib/client.ts";

type Input = { issueId: string; body: string; replyTo?: string };
type Output = { status: "created" | "maybe_created"; commentId?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const query = "mutation ($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { id url } } }";
  const { commentCreate } = await gql(ctx, query, { input: { issueId: issueId(input.issueId), body: input.body, parentId: input.replyTo } }, true);
  if (!commentCreate?.success) throw fail("provider_rejected", "Linear did not create the comment");
  return { status: "created", commentId: commentCreate.comment.id, url: commentCreate.comment.url };
}
