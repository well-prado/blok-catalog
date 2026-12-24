// telegram/get-chat-member@1: Says whether a person is in a group or channel, and as what. The bot must run it to
// see others.
import { call, type Ctx } from "../lib/client.ts";

type Input = { chatId: string; userId: number };
type Output = {
  status: "creator" | "administrator" | "member" | "restricted" | "left" | "kicked";
  isMember: boolean;
  firstName: string;
  username: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/getChatMember", { json: { chat_id: input.chatId, user_id: input.userId } });
  const { status, user, is_member } = data.result;
  const isMember = status === "restricted" ? Boolean(is_member) : ["creator", "administrator", "member"].includes(status);
  return { status, isMember, firstName: user?.first_name ?? "", username: user?.username ?? null };
}
