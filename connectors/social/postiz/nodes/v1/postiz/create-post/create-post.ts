// postiz/create-post@1: Publishes now, schedules or saves as a draft one post on one or more channels.
// Postiz takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  mode: "now" | "schedule" | "draft";
  at?: string;
  channels: { channelId: string; provider: string; posts: { text: string; images?: { id: string; url: string; alt?: string }[] }[]; settings?: Record<string, unknown> }[];
  shortLink?: boolean;
};
type Output = { status: "created" | "maybe_created"; posts?: { postId: string; channelId: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (input.mode === "schedule" && !input.at) throw fail("invalid_input", "schedule needs at, the time to publish");
  const { data } = await call(ctx, "POST", "/posts", {
    json: {
      type: input.mode, date: new Date(input.at ?? (ctx as { now?: number }).now ?? Date.now()).toISOString(), shortLink: input.shortLink ?? false, tags: [],
      posts: input.channels.map((c) => ({
        integration: { id: c.channelId },
        value: c.posts.map((p) => ({ content: p.text, image: (p.images ?? []).map((x) => ({ id: x.id, path: x.url, alt: x.alt })) })),
        settings: { ...c.settings, __type: c.provider },
      })),
    },
    write: true,
  });
  return { status: "created", posts: (Array.isArray(data) ? data : []).map((x: any) => ({ postId: x.postId, channelId: x.integration })) };
}
