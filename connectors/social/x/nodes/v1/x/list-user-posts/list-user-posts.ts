// x/list-user-posts@1: Lists a person's posts, the newest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  userId: string;
  sinceId?: string;
  withReplies?: boolean;
  withReposts?: boolean;
  limit?: number;
  cursor?: string;
};
type Output = {
  posts: { id: string; text: string; createdAt: string; likes: number; reposts: number; replies: number; url: string }[];
  newestId: string | null;
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const exclude = [!input.withReplies && "replies", !input.withReposts && "retweets"].filter(Boolean).join(",") || undefined;
  const { data } = await call(ctx, "GET", `/2/users/${input.userId}/tweets`, {
    query: { max_results: input.limit ?? 10, since_id: input.sinceId, exclude, pagination_token: input.cursor, "tweet.fields": "created_at,public_metrics" },
  });
  const posts = (data.data ?? []).map((p: any) => ({
    id: p.id, text: p.text, createdAt: p.created_at, likes: p.public_metrics?.like_count ?? 0, reposts: p.public_metrics?.retweet_count ?? 0, replies: p.public_metrics?.reply_count ?? 0,
    url: `https://x.com/i/status/${p.id}`,
  }));
  return { posts, newestId: data.meta?.newest_id ?? null, cursor: data.meta?.next_token ?? null };
}
