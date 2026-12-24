// A fake Google Calendar on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/events.ts   (prints its URL; bind it as the calendar connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const EVENT = { id: "e1", status: "confirmed", summary: "Demo", description: "", location: "Room 1", htmlLink: "https://calendar/e1", start: { dateTime: "2027-01-10T10:00:00-03:00" }, end: { dateTime: "2027-01-10T11:00:00-03:00" }, attendees: [{ email: "ana@example.com", responseStatus: "accepted" }], hangoutLink: "https://meet/x" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/calendar/v3/calendars/primary/events", () => Response.json({ items: [EVENT] })],
  ["PATCH", "/calendar/v3/calendars/primary/events/e1", () => Response.json(EVENT)],
  ["DELETE", "/calendar/v3/calendars/primary/events/e1", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-calendar-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Calendar on ${startFake().url}`);
