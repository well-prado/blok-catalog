// x/get-user@1: Reads a person's profile by username, or the one of whoever gave the token.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { username?: string };
type Output = {
  id: string;
  username: string;
  name: string;
  description: string;
  followers: number;
  following: number;
  posts: number;
  verified: boolean;
  createdAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = input.username ? `/2/users/by/username/${input.username}` : "/2/users/me";
  const { data } = await call(ctx, "GET", path, { query: { "user.fields": "created_at,description,public_metrics,verified" } });
  const u = data?.data;
  if (!u) throw fail("not_found", data?.errors?.[0]?.detail ?? "no such user"); // X answers 200 for a user it does not have
  const m = u.public_metrics ?? {};
  return {
    id: u.id, username: u.username, name: u.name, description: u.description ?? "", followers: m.followers_count ?? 0, following: m.following_count ?? 0, posts: m.tweet_count ?? 0,
    verified: Boolean(u.verified), createdAt: u.created_at ?? null,
  };
}
