// neo4j/upsert-relationships@1: Creates or updates up to 1,000 relationships between nodes that exist. Repeating
// it writes the same.
import { type Ctx, cypher } from "../lib/client.ts";

type Input = {
  type: string;
  from: { label: string; key: string };
  to: { label: string; key: string };
  items: { from: unknown; to: unknown; properties?: Record<string, unknown> }[];
};
type Output = { count: number; created: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const at = (side: "to" | "from") => `:\`${input[side].label}\` {\`${input[side].key}\`: item.${side}}`;
  const target = at("to");
  const source = at("from");
  const statement = `UNWIND $items AS item MATCH (a${source}) MATCH (b${target}) `
    + `MERGE (a)-[r:\`${input.type}\`]->(b) SET r += item.properties RETURN count(*) AS total`;
  const { rows, changes } = await cypher(ctx, statement, { items: input.items.map((x) => ({ ...x, properties: x.properties ?? {} })) });
  return { count: Number(rows[0]?.total ?? 0), created: changes.relationshipsCreated };
}
