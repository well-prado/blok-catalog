// msgraph/send-chat-message@1: Graph answers the chat two people already have when asked to create it again, so
// opening it repeats nothing.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { graph, fail, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { chatId?: string; to?: string; text: string; html?: boolean };
type Output = { status: "sent" | "maybe_sent"; chatId?: string; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ((input.chatId === undefined) === (input.to === undefined)) throw fail("invalid_input", "give chatId or to, one of them");
  let chatId = input.chatId;
  if (chatId === undefined) {
    const me = (await graph(ctx, "GET", "/v1.0/me?$select=id")).body.id;
    const member = (user: string) => ({
      "@odata.type": "#microsoft.graph.aadUserConversationMember", roles: ["owner"],
      "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${user.replaceAll("'", "''")}')`,
    });
    chatId = String((await graph(ctx, "POST", "/v1.0/chats", { body: { chatType: "oneOnOne", members: [member(me), member(input.to!)] } })).body.id);
  }
  const { body } = await graph(ctx, "POST", `/v1.0/chats/${encodeURIComponent(chatId)}/messages`, { body: { body: { contentType: input.html ? "html" : "text", content: input.text } }, maybe: "; the message may have been sent" });
  return { status: "sent", chatId, messageId: body.id };
}
