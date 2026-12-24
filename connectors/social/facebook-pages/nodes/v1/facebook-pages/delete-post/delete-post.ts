// facebook-pages/delete-post@1: Deletes a post, or a comment.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "DELETE", `/${encodeURIComponent(input.postId)}`);
  return { deleted: Boolean(data.success) };
}
