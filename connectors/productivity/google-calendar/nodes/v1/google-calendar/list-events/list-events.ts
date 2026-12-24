// google-calendar/list-events@1: Lists a calendar's events in a period, by start, repeated ones one by one.
import { calendar, seg, type CalendarCtx as Ctx } from "../lib/client.ts";

type Input = { calendarId?: string; from: string; to?: string; query?: string; limit?: number; cursor?: string };
type Output = {
  events: { id: string; status: string; summary: string; description: string; location: string; start: string; end: string; allDay: boolean; attendees: { email: string; response: string }[]; url: string; meetUrl: string | null }[];
  cursor: string | null;
};

const event = (e: any) => ({
  id: e.id, status: e.status ?? "", summary: e.summary ?? "", description: e.description ?? "", location: e.location ?? "",
  start: e.start?.dateTime ?? e.start?.date ?? "", end: e.end?.dateTime ?? e.end?.date ?? "", allDay: Boolean(e.start?.date),
  attendees: (e.attendees ?? []).map((a: any) => ({ email: a.email ?? "", response: a.responseStatus ?? "" })),
  url: e.htmlLink ?? "", meetUrl: e.hangoutLink ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", timeMin: input.from, maxResults: String(input.limit ?? 100) });
  if (input.to) q.set("timeMax", input.to);
  if (input.query) q.set("q", input.query);
  if (input.cursor) q.set("pageToken", input.cursor);
  const { body } = await calendar(ctx, "GET", `/calendar/v3/calendars/${seg(input.calendarId ?? "primary")}/events?${q}`);
  return { events: (body.items ?? []).map(event), cursor: body.nextPageToken ?? null };
}
