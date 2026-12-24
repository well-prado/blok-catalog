// neo4j/query@1: Runs a Cypher statement that only reads; one that writes is refused.
import { type Ctx, cypher } from "../lib/client.ts";

type Input = { statement: string; params?: Record<string, unknown> };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { rows: (await cypher(ctx, input.statement, input.params, "READ")).rows };
}
