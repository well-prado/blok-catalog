// wordpress/delete-post@1: Puts a post or a page in the trash, or erases it for good.
import { call, type Ctx } from "../lib/client.ts";

type Input = { type?: "posts" | "pages"; postId: number; forever?: boolean };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/wp-json/wp/v2/${input.type ?? "posts"}/${input.postId}`, { query: { force: input.forever ?? false } });
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
