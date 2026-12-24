// facebook-pages/create-photo-post@1: Publishes a photo from a public URL on the Page.
// the Facebook Graph API takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { pageId: string; imageUrl: string; caption?: string };
type Output = { status: "posted" | "maybe_posted"; photoId?: string; postId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.pageId)}/photos`, {
    json: { url: input.imageUrl, caption: input.caption },
    write: true,
  });
  return { status: "posted", photoId: data.id, postId: data.post_id };
}
