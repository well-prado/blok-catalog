// google-calendar/list-changed-events@1: Lists the events made, changed or cancelled since a point in time, for a
// workflow that runs on a schedule.
import { calendar, seg, fail, type CalendarCtx as Ctx } from "../lib/client.ts";

type Input = { calendarId?: string; syncToken?: string };
type Output = {
  events: { id: string; status: string; summary: string; description: string; location: string; start: string; end: string; allDay: boolean; attendees: { email: string; response: string }[]; url: string; meetUrl: string | null; updated: string }[];
  syncToken: string;
};

const eventOf = (e: any) => ({
  id: e.id, status: e.status ?? "", summary: e.summary ?? "", description: e.description ?? "", location: e.location ?? "",
  start: e.start?.dateTime ?? e.start?.date ?? "", end: e.end?.dateTime ?? e.end?.date ?? "", allDay: Boolean(e.start?.date),
  attendees: (e.attendees ?? []).map((x: any) => ({ email: x.email ?? "", response: x.responseStatus ?? "" })),
  url: e.htmlLink ?? "", meetUrl: e.hangoutLink ?? null, updated: e.updated ?? "",
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const first = input.syncToken === undefined;
  const events: Output["events"] = [];
  let pageToken: string | undefined;
  for (;;) {
    const q = new URLSearchParams({ maxResults: "2500", singleEvents: "true", ...(first ? { fields: "nextPageToken,nextSyncToken" } : { syncToken: input.syncToken! }), ...(pageToken ? { pageToken } : {}) });
    const { status, body } = await calendar(ctx, "GET", `/calendar/v3/calendars/${seg(input.calendarId ?? "primary")}/events?${q}`, { pass: [410] });
    if (status === 410) throw fail("not_found", "Google no longer keeps this syncToken: start again without one");
    if (!first) events.push(...(body.items ?? []).map(eventOf));
    if (!body.nextPageToken) return { events, syncToken: body.nextSyncToken };
    pageToken = body.nextPageToken;
  }
}
