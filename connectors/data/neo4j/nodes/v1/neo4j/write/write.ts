// neo4j/write@1: Runs a Cypher statement that writes, in one transaction.
import { type Ctx, cypher } from "../lib/client.ts";

type Input = { statement: string; params?: Record<string, unknown>; atLeastOnce?: boolean };
type Output = {
  status: "done" | "maybe_done";
  rows?: unknown[];
  changes?: { nodesCreated: number; nodesDeleted: number; relationshipsCreated: number; relationshipsDeleted: number; propertiesSet: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.atLeastOnce && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_done" };
  return { status: "done", ...(await cypher(ctx, input.statement, input.params)) };
}
