// supadata/get-post@1: Reads the title, author and numbers of a video or post.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string };
type Output = {
  id: string;
  platform: string;
  type: string;
  url: string;
  title: string | null;
  description: string | null;
  author: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  tags: string[];
  createdAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/metadata", { query: { url: input.url } });
  const { views = null, likes = null, comments = null, shares = null } = data.stats ?? {};
  return {
    id: data.id, platform: data.platform, type: data.type, url: data.url ?? input.url, title: data.title ?? null, description: data.description ?? null,
    author: data.author?.username ?? data.author?.displayName ?? "", views, likes, comments, shares, tags: data.tags ?? [], createdAt: data.createdAt ?? null,
  };
}
