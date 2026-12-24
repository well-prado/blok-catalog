// google-business/reply-review@1: A review has one answer: a repeat writes the same one.
import { call, type Ctx, placePath } from "../lib/client.ts";

type Input = { account: string; location: string; reviewId: string; text: string };
type Output = { repliedAt: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `${placePath(input.account, input.location)}/reviews/${encodeURIComponent(input.reviewId)}/reply`, { json: { comment: input.text } });
  return { repliedAt: data.updateTime ?? "" };
}
