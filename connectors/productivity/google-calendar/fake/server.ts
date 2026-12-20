// A fake Google Calendar API v3 (events.insert, events.get, freebusy.query) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the calendar connection's apiBase and accessToken)
// Answers follow Google's documented shapes: the Event resource, the freeBusy response, and errors as
// {error: {code, message, errors: [{domain, reason, message}], status}}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "ya29.fake-calendar-token";
export const NO_SCOPE_TOKEN = "ya29.fake-token-without-calendar-scope";
export const CALENDAR = "team@example.com";
export const MEET_URL = "https://meet.google.com/abc-defg-hij";
export const BUSY = [{ start: "2026-12-21T13:00:00Z", end: "2026-12-21T14:00:00Z" }];

const refuse = (code: number, message: string, reason: string, status = "") =>
  Response.json({ error: { code, message, errors: [{ domain: "global", reason, message }], status } }, { status: code });

export function startFakeCalendar() {
  const events = new Map<string, any>(); // `${calendarId}/${eventId}`
  const known = new Set(["primary", CALENDAR]);
  let n = 0;
  const fake = startFakeHttp((req) => {
    const auth = req.headers.get("authorization");
    if (auth === `Bearer ${NO_SCOPE_TOKEN}`) return refuse(403, "Request had insufficient authentication scopes.", "insufficientPermissions", "PERMISSION_DENIED");
    if (auth !== `Bearer ${FAKE_TOKEN}`) {
      return refuse(401, "Request had invalid authentication credentials. Expected OAuth 2 access token.", "authError", "UNAUTHENTICATED");
    }
    const parts = req.path.split("/").map(decodeURIComponent); // ["", "calendar", "v3", ...]
    if (req.method === "POST" && req.path === "/calendar/v3/freeBusy") {
      const b = req.body ?? {};
      if (!b.timeMin || !b.timeMax) return refuse(400, "Missing timeMin or timeMax.", "required");
      const calendars: Record<string, unknown> = {};
      for (const { id } of b.items ?? []) {
        calendars[id] = known.has(id) ? { busy: id === CALENDAR ? BUSY : [] } : { errors: [{ domain: "global", reason: "notFound" }], busy: [] };
      }
      return Response.json({ kind: "calendar#freeBusy", timeMin: b.timeMin, timeMax: b.timeMax, calendars });
    }
    if (parts[3] !== "calendars" || parts[5] !== "events") return refuse(404, "Not Found", "notFound");
    const cal = parts[4]!;
    if (!known.has(cal)) return refuse(404, "Not Found", "notFound");
    if (req.method === "GET" && parts.length === 7) {
      const e = events.get(`${cal}/${parts[6]}`);
      return e ? Response.json(e) : refuse(404, "Not Found", "notFound");
    }
    if (req.method !== "POST" || parts.length !== 6) return refuse(404, "Not Found", "notFound");
    const b = req.body ?? {};
    if (!b.start || !b.end) return refuse(400, "Missing end time.", "required");
    if (b.id !== undefined && !/^[a-v0-9]{5,1024}$/.test(b.id)) return refuse(400, "Invalid resource id value.", "invalid");
    const id = b.id ?? `gen${++n}aaaa`;
    if (events.has(`${cal}/${id}`)) return refuse(409, "The requested identifier already exists.", "duplicate");
    const event: any = {
      kind: "calendar#event",
      id,
      status: "confirmed",
      htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
      iCalUID: `${id}@google.com`,
      summary: b.summary,
      start: b.start,
      end: b.end,
      ...(b.attendees ? { attendees: b.attendees.map((a: any) => ({ ...a, responseStatus: "needsAction" })) } : {}),
    };
    const create = b.conferenceData?.createRequest;
    if (create && req.query.get("conferenceDataVersion") === "1") {
      event.hangoutLink = MEET_URL;
      event.conferenceData = {
        createRequest: { ...create, status: { statusCode: "success" } },
        entryPoints: [{ entryPointType: "video", uri: MEET_URL, label: "meet.google.com/abc-defg-hij" }],
        conferenceSolution: { key: { type: "hangoutsMeet" }, name: "Google Meet" },
        conferenceId: "abc-defg-hij",
      };
    }
    events.set(`${cal}/${id}`, event);
    return Response.json(event);
  });
  return { ...fake, events };
}

if (import.meta.main) {
  const fake = startFakeCalendar();
  console.log(`fake Google Calendar on ${fake.url}  (accessToken: ${FAKE_TOKEN})`);
}
