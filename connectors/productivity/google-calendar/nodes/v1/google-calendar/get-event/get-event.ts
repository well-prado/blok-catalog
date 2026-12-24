// google-calendar/get-event@1: Reads one event, with who said they are coming.
import { calendar, seg, type CalendarCtx as Ctx } from "../lib/client.ts";

type Input = { calendarId?: string; eventId: string };
type Output = {
  event: { id: string; status: string; summary: string; description: string; location: string; start: string; end: string; allDay: boolean; attendees: { email: string; response: string }[]; url: string; meetUrl: string | null; updated: string };
};

const eventOf = (e: any) => ({
  id: e.id, status: e.status ?? "", summary: e.summary ?? "", description: e.description ?? "", location: e.location ?? "",
  start: e.start?.dateTime ?? e.start?.date ?? "", end: e.end?.dateTime ?? e.end?.date ?? "", allDay: Boolean(e.start?.date),
  attendees: (e.attendees ?? []).map((x: any) => ({ email: x.email ?? "", response: x.responseStatus ?? "" })),
  url: e.htmlLink ?? "", meetUrl: e.hangoutLink ?? null, updated: e.updated ?? "",
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await calendar(ctx, "GET", `/calendar/v3/calendars/${seg(input.calendarId ?? "primary")}/events/${seg(input.eventId)}`);
  return { event: eventOf(body) };
}
