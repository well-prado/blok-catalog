// evolution-api/list-groups@1: Lists the groups the number is in.
import { call, type Ctx } from "../lib/client.ts";

type Input = { instance: string };
type Output = { groups: { chatId: string; name: string; members: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/group/fetchAllGroups/${encodeURIComponent(input.instance)}`, { query: { getParticipants: false } });
  return { groups: (Array.isArray(data) ? data : []).map((g: any) => ({ chatId: g.id, name: g.subject ?? "", members: g.size ?? 0 })) };
}
