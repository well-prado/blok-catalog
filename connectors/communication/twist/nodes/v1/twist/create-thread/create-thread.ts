// twist/create-thread@1: Opens a thread in a channel.
// Twist takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, threadOf } from "../lib/client.ts";

type Input = { channelId: string; title: string; content: string; recipients?: number[] };
type Output = {
  status: "created" | "maybe_created";
  thread?: { id: string; title: string; content: string; channelId: string; creatorId: string; comments: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/threads/add", {
    form: { channel_id: input.channelId, title: input.title, content: input.content, recipients: input.recipients && JSON.stringify(input.recipients) }, write: true,
  });
  return { status: "created", thread: threadOf(data) };
}
