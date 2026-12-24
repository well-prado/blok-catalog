// youtube/reply-comment@1: Answers a comment as the connection's channel.
// the YouTube Data API takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx, signedIn } from "../lib/client.ts";

type Input = { commentId: string; text: string };
type Output = { status: "posted" | "maybe_posted"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  signedIn(ctx, true);
  const { data } = await call(ctx, "POST", "/youtube/v3/comments", {
    query: { part: "snippet" },
    json: { snippet: { parentId: input.commentId, textOriginal: input.text } },
    write: true,
  });
  return { status: "posted", id: data.id };
}
