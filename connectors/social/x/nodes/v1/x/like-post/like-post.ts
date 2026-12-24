// x/like-post@1: Likes a post, or takes the like back.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string; undo?: boolean };
type Output = { liked: boolean };

// Who the token belongs to: X wants the id in the path.
const me = async (ctx: Ctx) => String((await call(ctx, "GET", "/2/users/me")).data.data.id);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const likes = `/2/users/${await me(ctx)}/likes`;
  const { data } = input.undo ? await call(ctx, "DELETE", `${likes}/${input.postId}`) : await call(ctx, "POST", likes, { json: { tweet_id: input.postId } });
  return { liked: Boolean(data.data.liked) };
}
