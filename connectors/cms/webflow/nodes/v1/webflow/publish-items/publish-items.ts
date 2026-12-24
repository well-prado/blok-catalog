// webflow/publish-items@1: Puts staged items on the live site.
import { call, type Ctx, itemsPath } from "../lib/client.ts";

type Input = { collectionId: string; itemIds: string[] };
type Output = { published: string[]; problems: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `${itemsPath(input.collectionId)}/publish`, { json: { itemIds: input.itemIds } });
  return { published: data.publishedItemIds ?? [], problems: (data.errors ?? []).map((x: unknown) => (typeof x === "string" ? x : JSON.stringify(x))) };
}
