// disqus/list-threads@1: Lists a site's pages that have comments, the newest first.
import { call, type Ctx, threadOf } from "../lib/client.ts";

type Input = { forum: string; url?: string; since?: string; cursor?: string; limit?: number };
type Output = {
  threads: { threadId: string; title: string; url: string | null; identifiers: string[]; posts: number; likes: number; closed: boolean; createdAt: string }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/threads/list.json", { query: { forum: input.forum, "thread:link": input.url, since: input.since, cursor: input.cursor, limit: input.limit ?? 25 } });
  return { threads: data.response.map(threadOf), nextCursor: data.cursor?.hasNext ? data.cursor.next : null };
}
