// discord/set-role@1: Gives a member a role, or takes it away. Repeating it changes nothing.
import { call, type Ctx } from "../lib/client.ts";

type Input = { guildId: string; userId: string; roleId: string; has: boolean; reason?: string };
type Output = { has: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, input.has ? "PUT" : "DELETE", `/guilds/${input.guildId}/members/${input.userId}/roles/${input.roleId}`, {
    headers: input.reason ? { "x-audit-log-reason": encodeURIComponent(input.reason) } : {},
  });
  return { has: input.has };
}
