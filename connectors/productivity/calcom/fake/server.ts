// A fake Cal.com API v2 (GET /v2/bookings) on the shared fake-http kit, plus a signer for Cal.com webhooks.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the calcom connection's apiBase and apiKey)
// Answers follow Cal.com's documented shapes: {status: "success", data, pagination} and
// {status: "error", error: {code, message}}.
import { createHmac } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "cal_test_fakekey0123456789";
export const WEBHOOK_SECRET = "fake-calcom-webhook-secret";

export const sign = (body: string, secret = WEBHOOK_SECRET) => createHmac("sha256", secret).update(body).digest("hex");

const host = { id: 1, name: "Ana", email: "ana@example.com", username: "ana", timeZone: "America/Sao_Paulo" };
const booking = (id: number, status: string, start: string, attendee: string, eventTypeId = 50) => ({
  id,
  uid: `uid-${id}`,
  title: `Meeting ${id}`,
  description: "",
  hosts: [host],
  status,
  start,
  end: new Date(Date.parse(start) + 30 * 60_000).toISOString(),
  duration: 30,
  eventTypeId,
  eventType: { id: eventTypeId, slug: "30min" },
  meetingUrl: `https://app.cal.com/video/uid-${id}`,
  location: `https://app.cal.com/video/uid-${id}`,
  absentHost: false,
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
  attendees: [{ name: attendee.split("@")[0], email: attendee, timeZone: "America/Sao_Paulo", language: "pt", absent: false }],
  guests: [],
  bookingFieldsResponses: {},
});

export const BOOKINGS = [
  booking(1, "accepted", "2026-12-21T13:00:00.000Z", "bia@example.com"),
  booking(2, "accepted", "2026-12-22T13:00:00.000Z", "caio@example.com"),
  booking(3, "cancelled", "2026-12-23T13:00:00.000Z", "bia@example.com", 51),
  booking(4, "pending", "2026-12-24T13:00:00.000Z", "dani@example.com"),
  booking(5, "accepted", "2026-11-20T13:00:00.000Z", "bia@example.com"),
];
const NOW = Date.parse("2026-12-20T00:00:00.000Z");

const refuse = (status: number, code: string, message: string) =>
  Response.json({ status: "error", timestamp: "2026-12-20T00:00:00.000Z", path: "/v2/bookings", error: { code, message } }, { status });

export function startFakeCalcom() {
  return startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_KEY}`) return refuse(401, "UnauthorizedException", "Invalid Access Token.");
    if (req.method !== "GET" || req.path !== "/v2/bookings") return refuse(404, "NotFoundException", `Cannot ${req.method} ${req.path}`);
    if (req.headers.get("cal-api-version") !== "2024-08-13") return refuse(400, "BadRequestException", "cal-api-version header missing or unknown");
    const q = req.query;
    const take = Number(q.get("take") ?? 100);
    const skip = Number(q.get("skip") ?? 0);
    if (!(take >= 1 && take <= 250)) return refuse(400, "BadRequestException", "take must not be greater than 250");
    const statuses = q.get("status")?.split(",") ?? [];
    const keep = (b: (typeof BOOKINGS)[number]) => {
      const start = Date.parse(b.start);
      const is: Record<string, boolean> = {
        upcoming: start >= NOW && b.status === "accepted",
        past: start < NOW,
        cancelled: b.status === "cancelled",
        unconfirmed: b.status === "pending",
        recurring: false,
      };
      return (
        (!statuses.length || statuses.some((s) => is[s])) &&
        (!q.get("attendeeEmail") || b.attendees.some((a) => a.email === q.get("attendeeEmail"))) &&
        (!q.get("eventTypeId") || b.eventTypeId === Number(q.get("eventTypeId"))) &&
        (!q.get("afterStart") || start > Date.parse(q.get("afterStart")!)) &&
        (!q.get("beforeEnd") || Date.parse(b.end) < Date.parse(q.get("beforeEnd")!))
      );
    };
    const all = BOOKINGS.filter(keep).sort((a, b) => (q.get("sortStart") === "desc" ? -1 : 1) * (Date.parse(a.start) - Date.parse(b.start)));
    const data = all.slice(skip, skip + take);
    return Response.json({
      status: "success",
      data,
      pagination: {
        totalItems: all.length,
        remainingItems: Math.max(0, all.length - skip - data.length),
        returnedItems: data.length,
        itemsPerPage: take,
        currentPage: Math.floor(skip / take) + 1,
        totalPages: Math.ceil(all.length / take),
        hasNextPage: skip + data.length < all.length,
        hasPreviousPage: skip > 0,
      },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeCalcom();
  console.log(`fake Cal.com on ${fake.url}  (apiKey: ${FAKE_KEY}, webhookSecret: ${WEBHOOK_SECRET})`);
}
