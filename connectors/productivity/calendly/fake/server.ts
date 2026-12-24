// A fake Calendly on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the calendly connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ title: "Refused", message, details: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/users/me", () => Response.json({ resource: { uri: "https://api.calendly.com/users/u1", current_organization: "https://api.calendly.com/organizations/o1" } })],
  ["GET", "/event_types", () => Response.json({ collection: [{ uri: "https://api.calendly.com/event_types/t1", name: "Intro", duration: 30, scheduling_url: "https://calendly.com/ada/intro", active: true }], pagination: { next_page_token: null } })],
  ["GET", "/event_type_available_times", () => Response.json({ collection: [{ status: "available", invitees_remaining: 1, start_time: "2027-01-10T12:00:00.000000Z", scheduling_url: "https://calendly.com/ada/intro/x" }] })],
  ["POST", "/invitees", () => Response.json({ resource: { uri: "i1", event: "e1", cancel_url: "https://calendly.com/c", reschedule_url: "https://calendly.com/r" } })],
  ["GET", "/scheduled_events", () => Response.json({ collection: [{ uri: "e1", name: "Intro", status: "active", start_time: "2027-01-10T12:00:00.000000Z", end_time: "2027-01-10T12:00:00.000000Z", location: { type: "zoom", join_url: "https://zoom.us/j/1" }, event_memberships: [{ user_email: "ada@example.com" }], invitees_counter: { active: 1, total: 1, limit: 1 } }], pagination: { next_page_token: "p2" } })],
  ["GET", "/scheduled_events/e1/invitees", () => Response.json({ collection: [{ uri: "i1", name: "Ana", email: "ana@example.com", status: "active", timezone: "America/Sao_Paulo", questions_and_answers: [{ question: "Topic?", answer: "BLOK", position: 0 }], cancel_url: "https://calendly.com/c", reschedule_url: "https://calendly.com/r", no_show: null }], pagination: {} })],
  ["POST", "/scheduled_events/e1/cancellation", () => Response.json({ resource: { canceled_by: "Ada", reason: "Sick" } }, { status: 201 })],
  ["POST", "/scheduling_links", () => Response.json({ resource: { booking_url: "https://calendly.com/d/abc", owner_type: "EventType" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-calendly-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Calendly on ${startFake().url}`);
