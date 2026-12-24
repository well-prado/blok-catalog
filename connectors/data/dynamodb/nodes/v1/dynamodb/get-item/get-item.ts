// dynamodb/get-item@1: Reads one item by its key; null when it is not there.
import { type Ctx, ask } from "../lib/client.ts";
import { itemOf, plainOf } from "../lib/marshal.ts";

type Input = { table: string; key: Record<string, unknown>; consistent?: boolean };
type Output = { item: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { Item } = await ask(ctx, "GetItem", { TableName: input.table, Key: itemOf(input.key), ConsistentRead: input.consistent });
  return { item: Item ? plainOf(Item) : null };
}
