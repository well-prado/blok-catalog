// directus/delete-item@1: Deletes an item; one that is not there is no error.
import { call, type Ctx, itemsOf } from "../lib/client.ts";

type Input = { collection: string; id: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", itemsOf(input.collection, input.id));
  return { deleted: true };
}
