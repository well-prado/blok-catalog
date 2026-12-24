// discord/list-channels@1: Lists a server's channels, in the order of its sidebar.
import { call, type Ctx, TYPES } from "../lib/client.ts";

type Input = { guildId: string };
type Output = {
  channels: { id: string; name: string; type: string; parentId: string | null; topic: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/guilds/${input.guildId}/channels`);
  const typeOf = (type: number) => Object.entries(TYPES).find(([, x]) => x === type)?.[0] ?? "other";
  const inOrder = data.sort((x: any, y: any) => (x.position ?? 0) - (y.position ?? 0));
  return { channels: inOrder.map((x: any) => ({ id: x.id, name: x.name, type: typeOf(x.type), parentId: x.parent_id ?? null, topic: x.topic ?? null })) };
}
