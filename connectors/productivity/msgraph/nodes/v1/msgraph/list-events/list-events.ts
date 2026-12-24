// msgraph/list-events@1: Lists what is in a calendar between two moments, each repeat of a series on its own.
import { graph, mailbox, fail, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { user?: string; from: string; until: string; timeZone?: string; limit?: number; cursor?: string };
type Output = {
  events: { id: string; subject: string; start: { dateTime: string; timeZone: string }; end: { dateTime: string; timeZone: string }; allDay: boolean; location: string; organizer: string; attendees: { email: string; response: string }[]; cancelled: boolean; url: string; meetingUrl: string | null; preview: string }[];
  cursor: string | null;
};

const eventOf = (e: any) => ({
  id: e.id, subject: e.subject ?? "", start: { dateTime: e.start.dateTime, timeZone: e.start.timeZone }, end: { dateTime: e.end.dateTime, timeZone: e.end.timeZone },
  allDay: Boolean(e.isAllDay), location: e.location?.displayName ?? "", organizer: e.organizer?.emailAddress?.address ?? "",
  attendees: (e.attendees ?? []).map((x: any) => ({ email: x.emailAddress?.address ?? "", response: x.status?.response ?? "none" })),
  cancelled: Boolean(e.isCancelled), url: e.webLink ?? "", meetingUrl: e.onlineMeeting?.joinUrl ?? null, preview: e.bodyPreview ?? "",
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.timeZone && /["\r\n]/.test(input.timeZone)) throw fail("invalid_input", "timeZone must be a zone name");
  const headers = { prefer: `outlook.timezone="${input.timeZone ?? "UTC"}"` };
  const q = new URLSearchParams({ startDateTime: input.from, endDateTime: input.until, $orderby: "start/dateTime", $top: String(input.limit ?? 50) });
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, `${mailbox(ctx, input.user)}/calendarView?${q}`), { headers });
  return { events: body.value.map(eventOf), cursor: nextPage(body) };
}
