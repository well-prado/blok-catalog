// directus/get-item@1: Reads one item.
import { call, type Ctx, itemsOf } from "../lib/client.ts";

type Input = { collection: string; id: string; fields?: string[] };
type Output = { item: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", itemsOf(input.collection, input.id), { query: { fields: input.fields?.join(",") } });
  return { item: data.data };
}
