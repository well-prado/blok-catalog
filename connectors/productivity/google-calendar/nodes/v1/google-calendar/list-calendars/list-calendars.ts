// google-calendar/list-calendars@1: Lists the calendars the account sees.
import { calendar, type CalendarCtx as Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { calendars: { id: string; name: string; primary: boolean; role: string; timeZone: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await calendar(ctx, "GET", "/calendar/v3/users/me/calendarList?maxResults=250");
  const calendars = (body.items ?? []).map((x: any) => ({
    id: x.id, name: x.summaryOverride ?? x.summary ?? "", primary: Boolean(x.primary), role: x.accessRole ?? "", timeZone: x.timeZone ?? "",
  }));
  return { calendars };
}
