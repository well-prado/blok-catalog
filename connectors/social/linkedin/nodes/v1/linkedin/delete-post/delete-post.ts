// linkedin/delete-post@1: Deletes a post by its URN. Deleting it again changes nothing.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/rest/posts/${encodeURIComponent(input.postId)}`);
  return { id: input.postId };
}
