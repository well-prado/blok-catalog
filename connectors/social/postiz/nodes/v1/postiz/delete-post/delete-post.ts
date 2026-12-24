// postiz/delete-post@1: Deletes a post from Postiz, with those created with it; one already published stays on the
// platform.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string };
type Output = { status: "deleted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/posts/${encodeURIComponent(input.postId)}`);
  return { status: "deleted" };
}
