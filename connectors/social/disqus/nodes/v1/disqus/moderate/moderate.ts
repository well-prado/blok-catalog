// disqus/moderate@1: Approves comments, marks them as spam, removes them or brings them back.
import { call, type Ctx } from "../lib/client.ts";

type Input = { commentIds: string[]; action: "approve" | "spam" | "remove" | "restore" };
type Output = { commentIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/posts/${input.action}.json`, { form: { post: input.commentIds } });
  return { commentIds: data.response.map((x: any) => String(x.id)) };
}
