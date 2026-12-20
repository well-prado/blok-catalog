// google-calendar/create-event@1: events.insert, with a Google Meet link when asked. The event id is the sha256 hex of
// ctx.stepKey (hex digits are base32hex, and 64 of them fit Google's 5-1024), so a step that reaches Google a second time
// gets 409 "already exists": the node then reads that event and answers it with status existing. The Meet requestId
// is the stepKey as well, so Google never makes two conferences for one step. Outside a run a random id is used.
import { createHash, randomUUID } from "node:crypto";
import { calendar, fail, seg, token, type CalendarCtx } from "../lib/client.ts";

type When = { dateTime?: string; date?: string; timeZone?: string };
type Input = {
  calendarId?: string;
  summary: string;
  description?: string;
  location?: string;
  start: When;
  end: When;
  attendees?: { email: string; displayName?: string; optional?: boolean }[];
  meet?: boolean;
  sendUpdates?: "all" | "externalOnly" | "none";
};
type Output = {
  status: "created" | "existing";
  eventId: string;
  eventStatus: string;
  htmlLink?: string;
  iCalUID?: string;
  start?: When;
  end?: When;
  meetUrl?: string;
  meetStatus?: "pending" | "success" | "failure";
};

const kind = (w: When) => (w.dateTime && !w.date ? "dateTime" : w.date && !w.dateTime ? "date" : null);

export const eventIdFor = (stepKey: string | null | undefined) =>
  stepKey ? createHash("sha256").update(stepKey).digest("hex") : randomUUID().replaceAll("-", "");

const when = (w: any): When | undefined =>
  w ? { ...(w.dateTime ? { dateTime: w.dateTime } : {}), ...(w.date ? { date: w.date } : {}), ...(w.timeZone ? { timeZone: w.timeZone } : {}) } : undefined;

function answer(status: Output["status"], e: any): Output {
  const video = e.conferenceData?.entryPoints?.find((p: any) => p.entryPointType === "video")?.uri;
  const meetUrl = e.hangoutLink ?? video;
  const meetStatus = e.conferenceData?.createRequest?.status?.statusCode;
  return {
    status,
    eventId: e.id,
    eventStatus: e.status ?? "confirmed",
    ...(e.htmlLink ? { htmlLink: e.htmlLink } : {}),
    ...(e.iCalUID ? { iCalUID: e.iCalUID } : {}),
    ...(e.start ? { start: when(e.start) } : {}),
    ...(e.end ? { end: when(e.end) } : {}),
    ...(meetUrl ? { meetUrl } : {}),
    ...(["pending", "success", "failure"].includes(meetStatus) ? { meetStatus } : {}),
  };
}

export default async function execute(input: Input, ctx: CalendarCtx): Promise<Output> {
  token(ctx); // a missing token is a configuration error, before anything else
  const a = kind(input.start);
  if (!a || a !== kind(input.end)) {
    throw fail("invalid_input", "start and end each need exactly one of dateTime or date, the same one");
  }
  const calendarId = input.calendarId ?? "primary";
  const id = eventIdFor(ctx.stepKey);
  const q = new URLSearchParams({ conferenceDataVersion: "1" });
  if (input.sendUpdates) q.set("sendUpdates", input.sendUpdates);
  const body = {
    id,
    summary: input.summary,
    description: input.description,
    location: input.location,
    start: input.start,
    end: input.end,
    attendees: input.attendees,
    ...(input.meet
      ? { conferenceData: { createRequest: { requestId: ctx.stepKey ?? id, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
      : {}),
  };
  const path = `/calendar/v3/calendars/${seg(calendarId)}/events`;
  const made = await calendar(ctx, "POST", `${path}?${q}`, { body, pass: [409], maybe: "; the event may have been created: retry the step, it finds it by its id" });
  if (made.status !== 409) return answer("created", made.body);

  // 409: an event with this id exists (a step that ran before made it). Read it back.
  let got;
  try {
    got = await calendar(ctx, "GET", `${path}/${seg(id)}?conferenceDataVersion=1`);
  } catch (e: any) {
    if (e?.code === "not_found") throw fail("conflict", `Google says event ${id} exists but cannot read it (it was deleted for good)`);
    throw e;
  }
  return answer("existing", got.body);
}
