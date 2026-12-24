// x/create-post@1: Publishes a post, a reply or a quote as the token's user.
// X takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { text: string; replyTo?: string; quote?: string; mediaIds?: string[] };
type Output = { status: "posted" | "maybe_posted"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  const { data } = await call(ctx, "POST", "/2/tweets", {
    json: {
      text: input.text, quote_tweet_id: input.quote,
      reply: input.replyTo && { in_reply_to_tweet_id: input.replyTo },
      media: input.mediaIds?.length ? { media_ids: input.mediaIds } : undefined,
    },
    write: true,
  });
  return { status: "posted", id: data.data.id, url: `https://x.com/i/status/${data.data.id}` };
}
