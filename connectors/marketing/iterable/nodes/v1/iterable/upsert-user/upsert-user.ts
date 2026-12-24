// iterable/upsert-user@1: Creates a user or merges fields into the one that is there.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { email?: string; userId?: string; fields?: Record<string, unknown>; mergeNested?: boolean };
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.userId) throw fail("invalid_input", "give email or userId");
  await call(ctx, "POST", "/api/users/update", {
    json: { email: input.email, userId: input.userId, dataFields: input.fields, mergeNestedObjects: input.mergeNested, preferUserId: input.userId ? true : undefined },
  });
  return { updated: true };
}
