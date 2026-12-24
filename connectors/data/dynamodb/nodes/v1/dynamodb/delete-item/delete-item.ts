// dynamodb/delete-item@1: Deletes one item by its key; one that is not there is no error.
import { type Ctx, ask } from "../lib/client.ts";
import { itemOf } from "../lib/marshal.ts";

type Input = { table: string; key: Record<string, unknown> };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await ask(ctx, "DeleteItem", { TableName: input.table, Key: itemOf(input.key) });
  return { deleted: true };
}
