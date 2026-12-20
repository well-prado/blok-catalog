// google-calendar/freebusy@1: freebusy.query for a list of calendars. Reads only, so a retry is always safe.
import { calendar, fail, token, type CalendarCtx } from "../lib/client.ts";

type Input = { timeMin: string; timeMax: string; calendarIds: string[]; timeZone?: string };
type Busy = { start: string; end: string };
type Output = {
  timeMin: string;
  timeMax: string;
  calendars: { id: string; busy: Busy[]; errors: { domain?: string; reason: string }[] }[];
};

export default async function execute(input: Input, ctx: CalendarCtx): Promise<Output> {
  token(ctx);
  if (!input.calendarIds?.length) throw fail("invalid_input", "calendarIds needs at least one calendar");
  if (Date.parse(input.timeMin) >= Date.parse(input.timeMax)) throw fail("invalid_input", "timeMin must come before timeMax");
  const { body } = await calendar(ctx, "POST", "/calendar/v3/freeBusy", {
    body: {
      timeMin: input.timeMin,
      timeMax: input.timeMax,
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      items: input.calendarIds.map((id) => ({ id })),
    },
  });
  const found = body?.calendars ?? {};
  return {
    timeMin: body?.timeMin ?? input.timeMin,
    timeMax: body?.timeMax ?? input.timeMax,
    calendars: input.calendarIds.map((id) => ({
      id,
      busy: (found[id]?.busy ?? []).map((b: any) => ({ start: String(b.start), end: String(b.end) })),
      errors: (found[id]?.errors ?? []).map((e: any) => ({ ...(e.domain ? { domain: String(e.domain) } : {}), reason: String(e.reason) })),
    })),
  };
}
