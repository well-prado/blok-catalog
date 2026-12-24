// dynamodb/query@1: Reads the items of one partition key, in the sort key's order, a page at a time.
import { fail, type Ctx, ask } from "../lib/client.ts";
import { plainOf, toTyped } from "../lib/marshal.ts";

type Input = {
  table: string;
  index?: string;
  key: Record<string, unknown>;
  sort?: { name: string; op: "=" | "<" | "<=" | ">" | ">=" | "begins_with"; value: unknown };
  descending?: boolean;
  limit?: number;
  cursor?: string;
};
type Output = { items: unknown[]; cursor: string | null };

const readCursor = (cursor: string) => {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw fail("invalid_input", "cursor is not one this node answered");
  }
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const [pair, ...rest] = Object.entries(input.key);
  if (!pair || rest.length) throw fail("invalid_input", "key must have one field, the partition key; the sort key goes in sort");
  const { sort } = input;
  const range = !sort ? "" : sort.op === "begins_with" ? " AND begins_with(#s, :s)" : ` AND #s ${sort.op} :s`;
  const { Items, LastEvaluatedKey } = await ask(ctx, "Query", {
    TableName: input.table, IndexName: input.index, KeyConditionExpression: `#p = :p${range}`,
    ExpressionAttributeNames: { "#p": pair[0], ...(sort ? { "#s": sort.name } : {}) },
    ExpressionAttributeValues: { ":p": toTyped(pair[1]), ...(sort ? { ":s": toTyped(sort.value) } : {}) },
    ScanIndexForward: !input.descending, Limit: input.limit ?? 100,
    ExclusiveStartKey: input.cursor === undefined ? undefined : readCursor(input.cursor),
  });
  return { items: Items.map(plainOf), cursor: LastEvaluatedKey ? Buffer.from(JSON.stringify(LastEvaluatedKey)).toString("base64url") : null };
}
