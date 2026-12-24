// segment/identify@1: Says who a user is.
import { call, type Ctx, about } from "../lib/client.ts";

type Input = { userId?: string; anonymousId?: string; traits: Record<string, unknown>; timestamp?: string };
type Output = { accepted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/v1/identify", { json: { ...about(ctx, input), traits: input.traits } });
  return { accepted: true };
}
