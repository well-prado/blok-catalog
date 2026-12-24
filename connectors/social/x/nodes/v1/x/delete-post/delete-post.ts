// x/delete-post@1: Deletes one of the user's posts.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "DELETE", `/2/tweets/${encodeURIComponent(input.postId)}`);
  return { deleted: data.data?.deleted === true };
}
