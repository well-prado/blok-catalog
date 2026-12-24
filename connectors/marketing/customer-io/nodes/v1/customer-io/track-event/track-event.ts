// customer-io/track-event@1: Records that a person did something; campaigns can start from it.
// Customer.io takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { personId: string; name: string; data?: Record<string, unknown>; timestamp?: number };
type Output = { status: "sent" | "maybe_sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  await call(ctx, "POST", `/api/v1/customers/${encodeURIComponent(input.personId)}/events`, { json: { name: input.name, data: input.data, timestamp: input.timestamp }, write: true });
  return { status: "sent" };
}
