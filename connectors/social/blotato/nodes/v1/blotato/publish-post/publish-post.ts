// blotato/publish-post@1: Publishes a post on one account, now, at a time, or in the calendar's next free slot.
// Blotato takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  accountId: string;
  platform: "twitter" | "instagram" | "facebook" | "linkedin" | "tiktok" | "threads" | "bluesky" | "pinterest" | "youtube" | "slack" | "discord" | "googlebusiness" | "telegram";
  text: string;
  mediaUrls?: string[];
  thread?: { text: string; mediaUrls?: string[] }[];
  target?: Record<string, unknown>;
  scheduledAt?: string;
  nextFreeSlot?: boolean;
};
type Output = { status: "created" | "maybe_created"; postId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (input.scheduledAt && input.nextFreeSlot) throw fail("invalid_input", "give scheduledAt or nextFreeSlot, not both");
  const { data } = await call(ctx, "POST", "/posts", {
    json: {
      post: {
        accountId: input.accountId,
        content: {
          text: input.text, mediaUrls: input.mediaUrls ?? [], platform: input.platform,
          additionalPosts: input.thread?.map((x) => ({ text: x.text, mediaUrls: x.mediaUrls ?? [] })),
        },
        target: { ...input.target, targetType: input.platform },
      },
      scheduledTime: input.scheduledAt, useNextFreeSlot: input.nextFreeSlot, // beside "post": inside it Blotato ignores them and publishes at once
    },
    write: true,
  });
  return { status: "created", postId: data.postSubmissionId };
}
