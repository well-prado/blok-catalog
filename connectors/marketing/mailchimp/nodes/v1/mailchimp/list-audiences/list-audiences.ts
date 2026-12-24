// mailchimp/list-audiences@1: Lists the audiences (lists), with how many people are in each.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { audiences: { listId: string; name: string; members: number; unsubscribed: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/3.0/lists", { query: { count: 1000, fields: "lists.id,lists.name,lists.stats" } });
  return { audiences: data.lists.map((l: any) => ({ listId: l.id, name: l.name, members: l.stats?.member_count ?? 0, unsubscribed: l.stats?.unsubscribe_count ?? 0 })) };
}
