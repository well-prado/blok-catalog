// neo4j/upsert-nodes@1: Creates or updates up to 1,000 nodes of a label, found by one property. Repeating it
// writes the same.
import { fail, type Ctx, cypher } from "../lib/client.ts";

type Input = { label: string; key: string; items: Record<string, unknown>[] };
type Output = { count: number; created: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.items.some((x) => x[input.key] === undefined || x[input.key] === null)) throw fail("invalid_input", `every item needs its ${input.key}`);
  const statement = `UNWIND $items AS item MERGE (n:\`${input.label}\` {\`${input.key}\`: item[$key]}) SET n += item RETURN count(*) AS total`;
  const { changes } = await cypher(ctx, statement, { items: input.items, key: input.key });
  return { count: input.items.length, created: changes.nodesCreated };
}
