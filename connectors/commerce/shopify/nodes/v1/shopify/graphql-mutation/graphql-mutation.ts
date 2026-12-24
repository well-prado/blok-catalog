// shopify/graphql-mutation@1: Runs any Admin GraphQL mutation (create a draft order, set inventory, tag a
// customer). The mutation's userErrors come back as provider_rejected.
// Shopify takes no idempotency key, so a step that has started before does nothing and answers maybe_done.
import { fail, type Ctx, graphql } from "../lib/client.ts";

type Input = { mutation: string; variables?: Record<string, unknown> };
type Output = { status: "done" | "maybe_done"; data?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_done" };
  const data = await graphql(ctx, input.mutation, input.variables, true);
  for (const field of Object.values(data ?? {}) as any[]) {
    if (field?.userErrors?.length) throw fail("provider_rejected", field.userErrors.map((u: any) => u.message).join("; "));
  }
  return { status: "done", data };
}
