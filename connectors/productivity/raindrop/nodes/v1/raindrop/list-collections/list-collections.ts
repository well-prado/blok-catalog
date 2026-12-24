// raindrop/list-collections@1: Lists the main collections.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { collections: { id: string; title: string; count: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/collections");
  return { collections: data.items.map((c: any) => ({ id: String(c._id), title: c.title, count: c.count ?? 0 })) };
}
