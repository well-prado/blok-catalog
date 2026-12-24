// google-business/create-post@1: Publishes an update on a location's profile.
// Google Business Profile takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, placePath } from "../lib/client.ts";

type Input = {
  account: string;
  location: string;
  text: string;
  language?: string;
  imageUrl?: string;
  button?: { action: "BOOK" | "ORDER" | "SHOP" | "LEARN_MORE" | "SIGN_UP" | "CALL"; url?: string };
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `${placePath(input.account, input.location)}/localPosts`, {
    json: {
      topicType: "STANDARD", summary: input.text, languageCode: input.language, media: input.imageUrl ? [{ mediaFormat: "PHOTO", sourceUrl: input.imageUrl }] : undefined,
      callToAction: input.button && { actionType: input.button.action, url: input.button.url },
    },
    write: true,
  });
  return { status: "created", id: data.name, url: data.searchUrl ?? "" };
}
