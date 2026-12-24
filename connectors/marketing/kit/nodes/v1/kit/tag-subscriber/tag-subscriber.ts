// kit/tag-subscriber@1: Tags a subscriber who exists, by address; repeating it changes nothing.
import { call, type Ctx } from "../lib/client.ts";

type Input = { tagId: string; email: string };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/v4/tags/${encodeURIComponent(input.tagId)}/subscribers`, { json: { email_address: input.email } });
  return { id: String(data.subscriber.id) };
}
