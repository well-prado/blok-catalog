// segment/track@1: Records that a user did something.
import { call, type Ctx, about } from "../lib/client.ts";

type Input = {
  event: string;
  userId?: string;
  anonymousId?: string;
  properties?: Record<string, unknown>;
  timestamp?: string;
};
type Output = { accepted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/v1/track", { json: { ...about(ctx, input), event: input.event, properties: input.properties } });
  return { accepted: true };
}
