// google-calendar/delete-event@1: Deletes an event.
import { calendar, seg, type CalendarCtx as Ctx } from "../lib/client.ts";

type Input = { calendarId?: string; eventId: string; sendUpdates?: "all" | "externalOnly" | "none" };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/calendar/v3/calendars/${seg(input.calendarId ?? "primary")}/events/${seg(input.eventId)}?sendUpdates=${input.sendUpdates ?? "none"}`;
  const { status } = await calendar(ctx, "DELETE", path, { pass: [410] });
  return { deleted: status !== 410 };
}
