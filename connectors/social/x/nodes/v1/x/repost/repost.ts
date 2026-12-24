// x/repost@1: Reposts a post, or takes the repost back.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string; undo?: boolean };
type Output = { reposted: boolean };

// Who the token belongs to: X wants the id in the path.
const me = async (ctx: Ctx) => String((await call(ctx, "GET", "/2/users/me")).data.data.id);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const reposts = `/2/users/${await me(ctx)}/retweets`;
  const { data } = input.undo ? await call(ctx, "DELETE", `${reposts}/${input.postId}`) : await call(ctx, "POST", reposts, { json: { tweet_id: input.postId } });
  return { reposted: Boolean(data.data.retweeted) };
}
