// google-calendar/update-event@1: Changes the fields given of an event; the others stay.
import { calendar, seg, type CalendarCtx as Ctx } from "../lib/client.ts";

type Input = {
  calendarId?: string;
  eventId: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { email: string; displayName?: string; optional?: boolean }[];
  sendUpdates?: "all" | "externalOnly" | "none";
};
type Output = {
  id: string;
  status: string;
  summary: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  attendees: { email: string; response: string }[];
  url: string;
  meetUrl: string | null;
};

const event = (e: any) => ({
  id: e.id, status: e.status ?? "", summary: e.summary ?? "", description: e.description ?? "", location: e.location ?? "",
  start: e.start?.dateTime ?? e.start?.date ?? "", end: e.end?.dateTime ?? e.end?.date ?? "", allDay: Boolean(e.start?.date),
  attendees: (e.attendees ?? []).map((a: any) => ({ email: a.email ?? "", response: a.responseStatus ?? "" })),
  url: e.htmlLink ?? "", meetUrl: e.hangoutLink ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { calendarId = "primary", eventId, sendUpdates = "none", ...changes } = input;
  const path = `/calendar/v3/calendars/${seg(calendarId)}/events/${seg(eventId)}?sendUpdates=${sendUpdates}`;
  return event((await calendar(ctx, "PATCH", path, { body: changes })).body);
}
