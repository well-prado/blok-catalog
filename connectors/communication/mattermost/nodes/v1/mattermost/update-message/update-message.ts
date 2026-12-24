// mattermost/update-message@1: Rewrites a message. Repeating it writes the same text again.
import { call, type Ctx } from "../lib/client.ts";

type Input = { messageId: string; text: string };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/api/v4/posts/${encodeURIComponent(input.messageId)}/patch`, { json: { message: input.text } });
  return { id: data.id };
}
