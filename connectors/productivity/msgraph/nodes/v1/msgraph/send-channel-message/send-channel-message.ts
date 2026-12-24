// msgraph/send-channel-message@1: Posts in a Teams channel, or answers a post, as the signed-in person.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { graph, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { teamId: string; channelId: string; text: string; html?: boolean; replyTo?: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const messages = `/v1.0/teams/${encodeURIComponent(input.teamId)}/channels/${encodeURIComponent(input.channelId)}/messages`;
  const path = input.replyTo ? `${messages}/${encodeURIComponent(input.replyTo)}/replies` : messages;
  const { body } = await graph(ctx, "POST", path, { body: { body: { contentType: input.html ? "html" : "text", content: input.text } }, maybe: "; the message may have been sent" });
  return { status: "sent", messageId: body.id, url: body.webUrl };
}
