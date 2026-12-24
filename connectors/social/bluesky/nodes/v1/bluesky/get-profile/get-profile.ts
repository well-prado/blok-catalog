// bluesky/get-profile@1: Reads an account's public profile.
import { call, type Ctx } from "../lib/client.ts";

type Input = { actor: string };
type Output = {
  did: string;
  handle: string;
  name: string;
  description: string;
  followers: number;
  follows: number;
  posts: number;
  avatarUrl: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/xrpc/app.bsky.actor.getProfile", { query: { actor: input.actor } });
  return {
    did: data.did, handle: data.handle, name: data.displayName ?? "", description: data.description ?? "", followers: data.followersCount ?? 0,
    follows: data.followsCount ?? 0, posts: data.postsCount ?? 0, avatarUrl: data.avatar ?? null,
  };
}
