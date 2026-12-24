// linkedin/create-post@1: Publishes a text post, with an article link if given, as a person or a company page.
// LinkedIn takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  author: string;
  text: string;
  article?: { url: string; title: string; description?: string };
  visibility?: "PUBLIC" | "CONNECTIONS";
};
type Output = { status: "posted" | "maybe_posted"; id?: string; url?: string };

// The Posts API reads commentary as "little text": its reserved characters are escaped so the text shows as written.
const plain = (text: string) => text.replace(/[\\|{}@[\]()<>*_~]/g, "\\$&");

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  const { headers } = await call(ctx, "POST", "/rest/posts", {
    json: {
      author: input.author, commentary: plain(input.text), visibility: input.visibility ?? "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      content: input.article && { article: { source: input.article.url, title: input.article.title, description: input.article.description } },
      lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
    },
    write: true,
  });
  const id = headers.get("x-restli-id") ?? "";
  return { status: "posted", id, url: `https://www.linkedin.com/feed/update/${id}` };
}
