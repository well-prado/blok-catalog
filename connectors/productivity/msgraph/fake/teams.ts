// A fake Microsoft Graph on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/teams.ts   (prints its URL; bind it as the msgraph connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "fake", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1.0/me/messages/m1/replyAll", () => new Response(null, { status: 202 })],
  ["POST", "/v1.0/me/messages", () => Response.json({ id: "d1", webLink: "https://outlook/d1" })],
  ["POST", "/v1.0/me/messages/m1/createReply", () => Response.json({ id: "d2", webLink: "https://outlook/d2" })],
  ["PATCH", "/v1.0/me/messages/m1", () => Response.json({ id: "m1" })],
  ["POST", "/v1.0/me/messages/m1/move", () => Response.json({ id: "m1b" })],
  ["GET", "/v1.0/me/calendarView", () => Response.json({ value: [{ id: "e1", subject: "Demo", start: { dateTime: "2027-01-10T10:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2027-01-10T11:00:00.0000000", timeZone: "UTC" }, isAllDay: false, location: { displayName: "Room 1" }, organizer: { emailAddress: { address: "me@example.com" } }, attendees: [{ emailAddress: { address: "ana@example.com" }, status: { response: "accepted" } }], isCancelled: false, webLink: "https://outlook/e1", onlineMeeting: { joinUrl: "https://teams/x" }, bodyPreview: "Hi" }] })],
  ["PATCH", "/v1.0/me/events/e1", () => Response.json({ id: "e1", subject: "Demo", start: { dateTime: "2027-01-10T10:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2027-01-10T11:00:00.0000000", timeZone: "UTC" }, isAllDay: false, location: { displayName: "Room 1" }, organizer: { emailAddress: { address: "me@example.com" } }, attendees: [{ emailAddress: { address: "ana@example.com" }, status: { response: "accepted" } }], isCancelled: false, webLink: "https://outlook/e1", onlineMeeting: { joinUrl: "https://teams/x" }, bodyPreview: "Hi" })],
  ["DELETE", "/v1.0/me/events/e2", () => new Response(null, { status: 204 })],
  ["POST", "/v1.0/me/events/e2/cancel", () => new Response(null, { status: 202 })],
  ["GET", "/v1.0/me/contacts", () => Response.json({ value: [{ id: "c1", displayName: "D'Ana", emailAddresses: [{ address: "ana@example.com" }], mobilePhone: "+5511", businessPhones: ["+5512"], companyName: "Blok" }] })],
  ["POST", "/v1.0/me/contacts", () => Response.json({ id: "c9" })],
  ["GET", "/v1.0/me/joinedTeams", () => Response.json({ value: [{ id: "t1", displayName: "Sales", description: null }] })],
  ["GET", "/v1.0/teams/t1/channels", () => Response.json({ value: [{ id: "19:abc", displayName: "General", membershipType: "standard" }] })],
  ["POST", "/v1.0/teams/t1/channels/19%3Aabc/messages/1700/replies", () => Response.json({ id: "1700", from: { user: { displayName: "Ada" } }, body: { contentType: "html", content: "<p>Hi <b>all</b></p>" }, createdDateTime: "2026-12-01T00:00:00Z", webUrl: "https://teams/m", messageType: "message", replies: [{}] })],
  ["GET", "/v1.0/teams/t1/channels/19%3Aabc/messages", () => Response.json({ value: [{ id: "1700", from: { user: { displayName: "Ada" } }, body: { contentType: "html", content: "<p>Hi <b>all</b></p>" }, createdDateTime: "2026-12-01T00:00:00Z", webUrl: "https://teams/m", messageType: "message", replies: [{}] }, { id: "1", messageType: "systemEventMessage" }] })],
  ["GET", "/v1.0/me/chats", () => Response.json({ value: [{ id: "19:x", chatType: "oneOnOne", topic: null, members: [{ displayName: "Ada" }] }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/chats?$skiptoken=2" })],
  ["GET", "/v1.0/me", () => Response.json({ id: "u0" })],
  ["POST", "/v1.0/chats", () => Response.json({ id: "19:x" })],
  ["POST", "/v1.0/chats/19%3Ax/messages", () => Response.json({ id: "1700", from: { user: { displayName: "Ada" } }, body: { contentType: "html", content: "<p>Hi <b>all</b></p>" }, createdDateTime: "2026-12-01T00:00:00Z", webUrl: "https://teams/m", messageType: "message", replies: [{}] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-msgraph-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Microsoft Graph on ${startFake().url}`);
