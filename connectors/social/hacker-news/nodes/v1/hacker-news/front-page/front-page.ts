// hacker-news/front-page@1: Reads the stories on the front page now.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = { limit?: number };
type Output = {
  stories: { id: string; title: string; url: string | null; text: string | null; author: string; points: number; comments: number; createdAt: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/search", { query: { tags: "front_page", hitsPerPage: input.limit ?? 30 } });
  return { stories: data.hits.map(storyOf) };
}
