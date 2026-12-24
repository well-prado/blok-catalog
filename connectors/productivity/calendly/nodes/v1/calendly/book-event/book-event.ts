// calendly/book-event@1: Books a time for somebody, as if they had done it themselves.
// Calendly takes no idempotency key, so a step that has started before does nothing and answers maybe_booked.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  eventTypeUri: string;
  startsAt: string;
  name: string;
  email: string;
  timezone: string;
  location?: Record<string, unknown>;
};
type Output = {
  status: "booked" | "maybe_booked";
  eventUri?: string;
  inviteeUri?: string;
  cancelUrl?: string;
  rescheduleUrl?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_booked" };
  const { data } = await call(ctx, "POST", "/invitees", {
    json: { event_type: input.eventTypeUri, start_time: input.startsAt, invitee: { name: input.name, email: input.email, timezone: input.timezone }, location: input.location }, write: true,
  });
  const r = data.resource;
  return { status: "booked", eventUri: r.event, inviteeUri: r.uri, cancelUrl: r.cancel_url, rescheduleUrl: r.reschedule_url };
}
