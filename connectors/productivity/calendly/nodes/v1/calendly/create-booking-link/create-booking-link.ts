// calendly/create-booking-link@1: Makes a link that books an event type once. A step that starts again makes
// another link, and nobody has the first.
import { call, type Ctx } from "../lib/client.ts";

type Input = { eventTypeUri: string };
type Output = { url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/scheduling_links", { json: { max_event_count: 1, owner: input.eventTypeUri, owner_type: "EventType" } });
  return { url: data.resource.booking_url };
}
