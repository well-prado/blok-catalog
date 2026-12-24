// vero/track-event@1: Tells Vero that a user did something, which can start a journey; it creates the user if
// needed.
// Vero takes no idempotency key, so a step that has started before does nothing and answers maybe_tracked.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string; email?: string; event: string; data?: Record<string, unknown>; at?: string };
type Output = { status: "tracked" | "maybe_tracked" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_tracked" };
  await call(ctx, "POST", "/events/track", {
    json: { identity: { id: input.userId, email: input.email }, event_name: input.event, data: input.data, extras: input.at ? { created_at: input.at } : undefined },
    write: true,
  });
  return { status: "tracked" };
}
