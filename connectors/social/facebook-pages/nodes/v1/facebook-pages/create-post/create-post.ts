// facebook-pages/create-post@1: Publishes a text post on the Page, with a link if given, now or at a scheduled
// time.
// the Facebook Graph API takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { pageId: string; message: string; link?: string; publishAt?: number };
type Output = { status: "posted" | "maybe_posted"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.pageId)}/feed`, {
    json: {
      message: input.message, link: input.link,
      ...(input.publishAt ? { published: false, scheduled_publish_time: input.publishAt } : {}),
    },
    write: true,
  });
  return { status: "posted", id: data.id };
}
