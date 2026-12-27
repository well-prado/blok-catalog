// google-calendar/listen@1: the source of a stream that runs a workflow for each new event of a calendar, or each change
// of one. When Google no longer keeps the place it was at, it asks for what was updated since the last look.
import { calendar, fail, seg, type CalendarCtx } from "../lib/client.ts";
import { eventOf } from "../lib/event.ts";
import { nowWindow, poll, unseen, type PollCtx, type Window } from "../lib/poll.ts";

type Input = { calendarId?: string; on?: "created" | "changed"; everySeconds?: number };
type State = Window & { syncToken: string; page?: string; since?: number }; // since: catching up by update time

const LATE_MS = 60 * 60_000; // how late a new event may show up

export default async function execute(input: Input, ctx: CalendarCtx & PollCtx): Promise<{ nextAt: number }> {
  const on = input.on ?? "created";
  const id = input.calendarId ?? "primary";
  const list = async (q: Record<string, string | undefined>) => {
    const query = new URLSearchParams(Object.entries({ maxResults: "250", ...q }).filter((x): x is [string, string] => x[1] !== undefined));
    const { status, body } = await calendar(ctx, "GET", `/calendar/v3/calendars/${seg(id)}/events?${query}`, { pass: [410] });
    return status === 410 ? null : body;
  };
  const start = async (): Promise<State> => {
    const window = nowWindow();
    for (let pageToken: string | undefined; ; ) {
      const got = await list({ fields: "nextPageToken,nextSyncToken", pageToken });
      if (!got?.nextPageToken) return { ...window, syncToken: String(got.nextSyncToken) };
      pageToken = got.nextPageToken;
    }
  };

  return poll<State>(ctx, {
    of: ["google-calendar", id, on],
    everySeconds: input.everySeconds ?? 60,
    start,
    restart: async (last) => ({ syncToken: (await start()).syncToken, at: last.at, seen: last.seen, since: last.at }),
    look: async ({ syncToken, page, since, ...window }) => {
      const now = Date.now();
      const got = await list(since === undefined ? { syncToken, pageToken: page } : { updatedMin: new Date(since).toISOString(), pageToken: page });
      if (!got && since === undefined) throw fail("not_found", "Google no longer keeps this syncToken");
      if (!got) {
        ctx.log?.warn("the last look was too long ago for Google to list what changed since: those events are skipped");
        return { messages: [], state: { ...nowWindow(), syncToken } };
      }
      const items: any[] = [...(got.items ?? [])].sort((a, b) => String(a.updated).localeCompare(String(b.updated)));
      const more = Boolean(got.nextPageToken) || since !== undefined;
      const made = unseen(window, items.filter((e) => e.status !== "cancelled"), (e) => ({ id: e.id, at: Date.parse(e.created) }), more ? window.at : now, LATE_MS);
      const messages = (on === "created" ? made.fresh : items).map((e) => ({ id: on === "created" ? String(e.id) : `${e.id}:${e.updated ?? e.etag}`, value: eventOf(e) }));
      const place = got.nextPageToken ? { page: String(got.nextPageToken), ...(since === undefined ? {} : { since }) } : {};
      return { messages, more, state: { ...(on === "created" ? made.window : { at: more ? window.at : now, seen: {} }), syncToken: String(got.nextPageToken || since !== undefined ? syncToken : got.nextSyncToken), ...place } };
    },
  });
}
