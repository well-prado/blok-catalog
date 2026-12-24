// discord/find-members@1: Finds a server's members whose name or nickname starts with a text.
import { call, type Ctx } from "../lib/client.ts";

type Input = { guildId: string; query: string; limit?: number };
type Output = {
  members: { userId: string; username: string; name: string; isBot: boolean; roleIds: string[]; joinedAt: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/guilds/${input.guildId}/members/search`, { query: { query: input.query, limit: input.limit } });
  return {
    members: data.map((m: any) => ({
      userId: m.user.id, username: m.user.username, name: m.nick ?? m.user.global_name ?? m.user.username, isBot: Boolean(m.user.bot), roleIds: m.roles,
      joinedAt: m.joined_at ?? null,
    })),
  };
}
