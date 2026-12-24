// discord/list-roles@1: Lists a server's roles.
import { call, type Ctx } from "../lib/client.ts";

type Input = { guildId: string };
type Output = { roles: { id: string; name: string; managed: boolean; position: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/guilds/${input.guildId}/roles`);
  return { roles: data.map((r: any) => ({ id: r.id, name: r.name, managed: Boolean(r.managed), position: r.position })) };
}
