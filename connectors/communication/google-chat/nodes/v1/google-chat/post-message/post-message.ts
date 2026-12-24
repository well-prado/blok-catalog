// google-chat/post-message@1: Posts a message in a space, or in one of its threads. A repeated step posts once.
import { call, type Ctx, requestId, spacePath } from "../lib/client.ts";

type Input = { channel: string; text: string; threadId?: string; cards?: Record<string, unknown>[] };
type Output = { id: string; provider: string; threadId: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const thread = input.threadId && (input.threadId.startsWith("spaces/") ? { name: input.threadId } : { threadKey: input.threadId });
  const { data } = await call(ctx, "POST", `${spacePath(input.channel)}/messages`, {
    query: { requestId: requestId(ctx), messageReplyOption: thread ? "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD" : undefined },
    json: { text: input.text, cardsV2: input.cards, thread: thread || undefined },
  });
  return { id: data.name, provider: "google-chat", threadId: data.thread?.name ?? null };
}
