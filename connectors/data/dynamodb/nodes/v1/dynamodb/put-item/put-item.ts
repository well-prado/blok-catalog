// dynamodb/put-item@1: Writes an item, over the one with the same key.
import { type Ctx, ask } from "../lib/client.ts";
import { itemOf } from "../lib/marshal.ts";

type Input = { table: string; item: Record<string, unknown>; onlyIfAbsent?: string };
type Output = { written: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await ask(ctx, "PutItem", {
    TableName: input.table, Item: itemOf(input.item),
    ...(input.onlyIfAbsent ? { ConditionExpression: "attribute_not_exists(#k)", ExpressionAttributeNames: { "#k": input.onlyIfAbsent } } : {}),
  });
  return { written: true };
}
