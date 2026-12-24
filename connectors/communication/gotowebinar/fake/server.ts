// A fake GoTo Webinar on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the gotowebinar connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errorCode: "Fake", description: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/organizers/fake-gotowebinar-organizerkey/webinars", () => new Response("{ \"_embedded\": { \"webinars\": [{ \"webinarKey\": \"5678901234567890123\", \"subject\": \"Demo\", \"description\": \"\", \"times\": [{ \"startTime\": \"2027-01-10T12:00:00Z\", \"endTime\": \"2027-01-10T13:00:00Z\" }], \"timeZone\": \"America/Sao_Paulo\", \"registrationUrl\": \"https://attendee.gotowebinar.com/register/1\", \"numberOfRegistrants\": 4, \"inSession\": false }] }, \"page\": { \"size\": 100, \"totalElements\": 1, \"totalPages\": 1, \"number\": 0 } }", { status: 200, headers: { "content-type": "application/json" } })],
  ["GET", "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123", () => new Response("{ \"webinarKey\": 5678901234567890123, \"subject\": \"Demo\", \"description\": \"\", \"times\": [{ \"startTime\": \"2027-01-10T12:00:00Z\", \"endTime\": \"2027-01-10T13:00:00Z\" }], \"timeZone\": \"America/Sao_Paulo\", \"registrationUrl\": \"https://attendee.gotowebinar.com/register/1\", \"numberOfRegistrants\": 4, \"inSession\": false }", { status: 200, headers: { "content-type": "application/json" } })],
  ["POST", "/organizers/fake-gotowebinar-organizerkey/webinars", () => new Response("{ \"webinarKey\": \"5678901234567890123\" }", { status: 201, headers: { "content-type": "application/json" } })],
  ["POST", "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants", () => new Response("{ \"registrantKey\": 1234567890123456789, \"joinUrl\": \"https://global.gotowebinar.com/join/1\" }", { status: 201, headers: { "content-type": "application/json" } })],
  ["GET", "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants", () => new Response("[{ \"registrantKey\": 1234567890123456789, \"firstName\": \"Ana\", \"lastName\": \"Lima\", \"email\": \"ana@example.com\", \"status\": \"APPROVED\", \"registrationDate\": \"2027-01-01T00:00:00Z\", \"joinUrl\": \"https://global.gotowebinar.com/join/1\" }]", { status: 200, headers: { "content-type": "application/json" } })],
  ["GET", "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/attendees", () => new Response("{ \"_embedded\": { \"attendeeParticipationResponses\": [{ \"registrantKey\": 1234567890123456789, \"sessionKey\": 98765432, \"firstName\": \"Ana\", \"lastName\": \"Lima\", \"email\": \"ana@example.com\", \"attendanceTimeInSeconds\": 3000, \"attendance\": [] }] }, \"page\": { \"size\": 100, \"totalElements\": 1, \"totalPages\": 1, \"number\": 0 } }", { status: 200, headers: { "content-type": "application/json" } })],
  ["DELETE", "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants/12", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-gotowebinar-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake GoTo Webinar on ${startFake().url}`);
