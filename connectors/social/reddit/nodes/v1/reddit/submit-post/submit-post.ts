// reddit/submit-post@1: Publishes a post in a subreddit: a text or a link.
// Reddit takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  subreddit: string;
  title: string;
  text?: string;
  url?: string;
  flairId?: string;
  nsfw?: boolean;
  spoiler?: boolean;
  sendReplies?: boolean;
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if ((input.text === undefined) === (input.url === undefined)) throw fail("invalid_input", "give either text or url");
  const { data } = await call(ctx, "POST", "/api/submit", {
    form: {
      api_type: "json", sr: input.subreddit, title: input.title, kind: input.url === undefined ? "self" : "link", text: input.text, url: input.url,
      flair_id: input.flairId, nsfw: input.nsfw, spoiler: input.spoiler, sendreplies: input.sendReplies,
    },
    write: true,
  });
  return { status: "created", id: data.json.data.name, url: data.json.data.url };
}
