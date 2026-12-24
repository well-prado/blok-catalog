// calendly/cancel-event@1: Cancels an event and tells who booked it. One already cancelled is refused.
import { call, type Ctx, uuidOf } from "../lib/client.ts";

type Input = { eventUri: string; reason?: string };
type Output = { status: "canceled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/scheduled_events/${uuidOf(input.eventUri)}/cancellation`, { json: { reason: input.reason } });
  return { status: "canceled" };
}
