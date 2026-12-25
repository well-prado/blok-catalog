// directus/update-item@1: Changes the fields given of one item.
import { call, type Ctx, itemsOf } from "../lib/client.ts";

type Input = { collection: string; id: string; data: Record<string, unknown> };
type Output = { item: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = itemsOf(input.collection, input.id);
  const { data } = await call(ctx, "PATCH", path, { json: input.data });
  // An empty answer: the item does not exist, or the token may not read it. Reading it says which.
  return { item: (data ?? (await call(ctx, "GET", path)).data).data };
}
