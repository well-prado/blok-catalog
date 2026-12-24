// zulip/send-message@1: stream and private are the names every server version takes for channel and direct.
// Zulip takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { content: string; channel?: string; topic?: string; users?: string[] };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (Boolean(input.channel) === Boolean(input.users?.length)) throw fail("invalid_input", "give either channel or users");
  const to = input.channel ? { type: "stream", to: input.channel, topic: input.topic } : { type: "private", to: JSON.stringify(input.users) };
  const { data } = await call(ctx, "POST", "/api/v1/messages", { form: { ...to, content: input.content }, write: true });
  return { status: "sent", id: String(data.id) };
}
