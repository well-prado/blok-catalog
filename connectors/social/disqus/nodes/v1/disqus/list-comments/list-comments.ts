// disqus/list-comments@1: Lists the comments of a site, or of one page of it, the newest first.
import { call, type Ctx, postOf } from "../lib/client.ts";

type Input = {
  forum: string;
  threadId?: string;
  show?: ("unapproved" | "approved" | "spam" | "deleted" | "flagged")[];
  since?: string;
  cursor?: string;
  limit?: number;
};
type Output = {
  comments: { postId: string; threadId: string; parentId: string | null; author: string; text: string; createdAt: string; likes: number; approved: boolean; spam: boolean; deleted: boolean }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = input.threadId ? "/threads/listPosts.json" : "/forums/listPosts.json";
  const { data } = await call(ctx, "GET", path, { query: { forum: input.forum, thread: input.threadId, since: input.since, cursor: input.cursor, limit: input.limit ?? 25, include: input.show } });
  return { comments: data.response.map(postOf), nextCursor: data.cursor?.hasNext ? data.cursor.next : null };
}
