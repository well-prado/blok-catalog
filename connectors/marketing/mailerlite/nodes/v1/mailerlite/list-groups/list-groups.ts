// mailerlite/list-groups@1: Lists the groups, by name.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name?: string; limit?: number; page?: number };
type Output = { groups: { id: string; name: string; active: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/groups", { query: { limit: input.limit ?? 50, page: input.page, "filter[name]": input.name, sort: "name" } });
  return { groups: data.data.map((g: any) => ({ id: g.id, name: g.name, active: g.active_count ?? 0 })) };
}
