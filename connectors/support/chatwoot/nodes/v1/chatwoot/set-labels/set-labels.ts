// chatwoot/set-labels@1: Sets a conversation's labels; the ones it had and are not in the list go.
import { call, type Ctx } from "../lib/client.ts";

type Input = { conversationId: number; labels: string[] };
type Output = { labels: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/conversations/${input.conversationId}/labels`, { json: { labels: input.labels } });
  return { labels: data.payload };
}
