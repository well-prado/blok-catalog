// monday/graphql@1: Runs any monday.com GraphQL query or mutation, for what the other nodes do not cover. The
// step's key goes as Idempotency-Key.
import { type Ctx, graphql } from "../lib/client.ts";

type Input = { query: string; variables?: Record<string, unknown> };
type Output = { data: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { data: await graphql(ctx, input.query, input.variables, true) };
}
