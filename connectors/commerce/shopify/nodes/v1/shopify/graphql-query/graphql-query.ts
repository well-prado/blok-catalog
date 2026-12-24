// shopify/graphql-query@1: Runs any read-only Admin GraphQL query, for what the other nodes do not cover.
import { type Ctx, graphql } from "../lib/client.ts";

type Input = { query: string; variables?: Record<string, unknown> };
type Output = { data: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { data: await graphql(ctx, input.query, input.variables) };
}
