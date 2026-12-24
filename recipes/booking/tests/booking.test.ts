// The recipe ejected into a real app with the google-calendar and resend connectors, run under blokctl dev --workers
// against their fakes. Slots are days ahead of today, so the tests never book the past.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, MEET_URL, startFakeCalendar } from "../../../connectors/productivity/google-calendar/fake/server";
import { FAKE_API_KEY, startFakeResend } from "../../../connectors/communication/resend/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CALENDAR = "primary";
const FROM = "Agenda <agenda@example.com>";
// 10:00 in São Paulo (13:00 UTC), `days` from today
const slot = (days: number, hour = 13, minute = 0) => {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
};
const inSaoPaulo = (iso: string) => {
  const d = new Date(Date.parse(iso) - 3 * 3_600_000);
  return `${d.toISOString().slice(0, 19)}-03:00`;
};

describe.skipIf(!hasBlokctl)("booking", () => {
  const calendar = startFakeCalendar();
  const resend = startFakeResend();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("booking", {
      connections: {
        google: { provider: "google", fields: { accessToken: FAKE_TOKEN, apiBase: calendar.url } },
        resend: { provider: "resend", fields: { apiKey: FAKE_API_KEY, apiBase: resend.url } },
      },
      env: { BLOK_PUBLIC_BOOKING_CALENDAR: CALENDAR, BLOK_PUBLIC_BOOKING_FROM: FROM },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    calendar.stop();
    resend.stop();
  });

  const book = async (body: Record<string, unknown>, ip = "203.0.113.1") => {
    const res = await fetch(`${app.url}/bookings`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ name: "Ana Souza", email: "ana@example.com", ...body }),
    });
    return { status: res.status, body: await res.json() };
  };
  const eventsAt = (start: string) => [...calendar.events.values()].filter((e) => e.start.dateTime === start);
  const mailsTo = (to: string) => resend.sent.filter((m) => m.to.includes(to));

  test("a free slot is booked with a Meet link, and the confirmation e-mail goes out once", async () => {
    const start = slot(3);
    const res = await book({ start: inSaoPaulo(start), meet: true, email: "meet@example.com" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ start: start, end: slot(3, 13, 30), status: "confirmed", meetUrl: MEET_URL });
    const id = res.body.id;
    expect(id).toMatch(/^bk_/);

    const [event] = eventsAt(start);
    expect(event.attendees).toEqual([{ email: "meet@example.com", displayName: "Ana Souza", responseStatus: "needsAction" }]);
    expect(event.hangoutLink).toBe(MEET_URL);

    const [mail] = await eventually(() => mailsTo("meet@example.com").length && mailsTo("meet@example.com"));
    expect(mail.from).toBe(FROM);
    expect(mail.html).toContain(MEET_URL);
    expect(mail.html).toContain(id);
    await Bun.sleep(1000);
    expect(mailsTo("meet@example.com").length).toBe(1);

    const got = await fetch(`${app.url}/bookings/${id}`).then((r) => r.json());
    expect(got).toMatchObject({ id, status: "confirmed", eventId: event.id, meetUrl: MEET_URL });
    expect((await fetch(`${app.url}/bookings/bk_nope`)).status).toBe(404);
  }, 20_000);

  test("without meet the event has no Meet link", async () => {
    const res = await book({ start: slot(3, 14), email: "nomeet@example.com" });
    expect(res.status).toBe(201);
    expect(res.body.meetUrl ?? null).toBeNull();
    expect(eventsAt(slot(3, 14))[0].hangoutLink).toBeUndefined();
  }, 20_000);

  test("the same slot booked twice, in another time zone too, is a 409 and makes one event", async () => {
    const start = slot(4);
    expect((await book({ start, email: "first@example.com" })).status).toBe(201);
    const again = await book({ start: inSaoPaulo(start), email: "second@example.com" });
    expect(again.status).toBe(409);
    expect(eventsAt(start).length).toBe(1);
  }, 20_000);

  test("two bookings of one slot at the same moment: one wins, the other is a 409", async () => {
    const start = slot(5);
    const both = await Promise.all([book({ start, email: "a@example.com" }, "203.0.113.20"), book({ start, email: "b@example.com" }, "203.0.113.21")]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(eventsAt(start).length).toBe(1);
  }, 20_000);

  test("a slot Google says is busy is a 409 and nothing is held", async () => {
    const start = slot(6);
    calendar.script({ method: "POST", path: "/calendar/v3/freeBusy", body: { timeMin: start, timeMax: slot(6, 13, 30), calendars: { [CALENDAR]: { busy: [{ start, end: slot(6, 14) }] } } } });
    expect((await book({ start })).status).toBe(409);
    expect((await book({ start })).status).toBe(201); // the hold was never taken
  }, 20_000);

  test("availability shows Google's busy times and the slots this app booked", async () => {
    calendar.script({ method: "POST", path: "/calendar/v3/freeBusy", body: { calendars: { [CALENDAR]: { busy: [{ start: slot(3, 16), end: slot(3, 17) }] } } } });
    const res = await fetch(`${app.url}/booking/availability?from=${encodeURIComponent(slot(3, 0))}&to=${encodeURIComponent(slot(3, 23))}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.slotMinutes).toBe(30);
    expect(body.busy).toEqual([{ start: slot(3, 16), end: slot(3, 17) }]);
    expect(body.booked.map((b: any) => b.start)).toEqual([slot(3), slot(3, 14)]);
  });

  test("a past slot or a bad e-mail is a 400, a slot off the half hour a 422", async () => {
    expect((await book({ start: slot(-1) })).status).toBe(400);
    expect((await book({ start: slot(7, 13, 15) })).status).toBe(422);
    expect((await book({ start: slot(7), email: "nope" })).status).toBe(400);
    expect(eventsAt(slot(7)).length).toBe(0);
  });

  test("while Google Calendar is down the booking is retried and made once", async () => {
    const start = slot(8);
    calendar.script({ method: "POST", path: "/calendar/v3/calendars/*/events", status: 503, times: 2 });
    const res = await book({ start, email: "outage@example.com" });
    expect([201, 202, 503]).toContain(res.status);
    await eventually(() => mailsTo("outage@example.com").length, 30_000);
    expect(eventsAt(start).length).toBe(1);
  }, 40_000);

  test("booking is rate limited per caller", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await book({ start: slot(-1) }, "198.51.100.7")).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
