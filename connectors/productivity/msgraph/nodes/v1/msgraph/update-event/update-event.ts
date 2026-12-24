// msgraph/update-event@1: Changes an event. Only what is given changes; the people invited get the update.
import { graph, mailbox, fail, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = {
  user?: string;
  eventId: string;
  subject?: string;
  body?: string;
  start?: { dateTime: string; timeZone: string };
  end?: { dateTime: string; timeZone: string };
  location?: string;
  attendees?: string[];
};
type Output = { eventId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const changes = {
    subject: input.subject, body: input.body === undefined ? undefined : { contentType: "html", content: input.body }, start: input.start, end: input.end,
    location: input.location === undefined ? undefined : { displayName: input.location },
    attendees: input.attendees?.map((address) => ({ emailAddress: { address }, type: "required" })),
  };
  if (Object.values(changes).every((x) => x === undefined)) throw fail("invalid_input", "nothing to change was given");
  const { body } = await graph(ctx, "PATCH", `${mailbox(ctx, input.user)}/events/${encodeURIComponent(input.eventId)}`, { body: changes });
  return { eventId: body.id };
}
