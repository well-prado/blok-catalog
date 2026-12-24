// webflow/update-item@1: Changes some of an item's fields. Repeating it writes the same values again.
import { call, type Ctx, itemsPath, itemOf } from "../lib/client.ts";

type Input = {
  collectionId: string;
  itemId: string;
  fields?: Record<string, unknown>;
  live?: boolean;
  draft?: boolean;
  archived?: boolean;
};
type Output = {
  id: string;
  fields: unknown;
  draft: boolean;
  archived: boolean;
  publishedAt: string | null;
  updatedAt: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `${itemsPath(input.collectionId)}/${encodeURIComponent(input.itemId)}${input.live ? "/live" : ""}`, {
    json: { fieldData: input.fields, isDraft: input.draft, isArchived: input.archived },
  });
  return itemOf(data);
}
