// mattermost/post-message@1: Posts a Markdown message to a channel, or as a reply in a thread.
// Mattermost takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channelId: string; text: string; threadId?: string; attachments?: Record<string, unknown>[] };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/api/v4/posts", {
    json: {
      channel_id: input.channelId, message: input.text, root_id: input.threadId,
      props: input.attachments && { attachments: input.attachments },
    },
    write: true,
  });
  return { status: "sent", id: data.id };
}
