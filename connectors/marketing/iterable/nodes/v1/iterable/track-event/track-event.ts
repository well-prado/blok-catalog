// iterable/track-event@1: The id makes it safe to repeat: Iterable keeps one event per id.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  event: string;
  email?: string;
  userId?: string;
  fields?: Record<string, unknown>;
  eventId?: string;
  at?: number;
};
type Output = { tracked: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.userId) throw fail("invalid_input", "give email or userId");
  await call(ctx, "POST", "/api/events/track", {
    json: { eventName: input.event, email: input.email, userId: input.userId, dataFields: input.fields, id: input.eventId ?? ctx.stepKey ?? undefined, createdAt: input.at },
  });
  return { tracked: true };
}
