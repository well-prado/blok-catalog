// google-calendar nodes against the fake Calendar API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY, CALENDAR, FAKE_TOKEN, MEET_URL, NO_SCOPE_TOKEN, startFakeCalendar } from "../fake/server";
import createContract from "../nodes/v1/google-calendar/create-event/create-event.contract.json";
import createEvent, { eventIdFor } from "../nodes/v1/google-calendar/create-event/create-event";
import freebusyContract from "../nodes/v1/google-calendar/freebusy/freebusy.contract.json";
import freebusy from "../nodes/v1/google-calendar/freebusy/freebusy";
import { limits } from "../nodes/v1/google-calendar/lib/client";

const fake = startFakeCalendar();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.events.clear();
});

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:schedule",
  attempt: 1,
  stepStarts: 1,
  connections: { calendar: { accessToken: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const withToken = (accessToken: string, apiBase = fake.url) => ctx({ connections: { calendar: { accessToken, apiBase } } });

async function failure(p: Promise<unknown>, contract: { errors: string[] }, token = FAKE_TOKEN) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(token);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

const meeting = {
  calendarId: CALENDAR,
  summary: "Kickoff",
  start: { dateTime: "2026-12-21T10:00:00-03:00", timeZone: "America/Sao_Paulo" },
  end: { dateTime: "2026-12-21T11:00:00-03:00", timeZone: "America/Sao_Paulo" },
  attendees: [{ email: "ana@example.com" }],
  meet: true,
  sendUpdates: "all" as const,
};

describe("create-event", () => {
  test("creates the event with an id from the stepKey and a Meet request, and answers the Meet link", async () => {
    const out = await createEvent(meeting, ctx());
    const id = eventIdFor("run_1:schedule");
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(out).toEqual({
      status: "created",
      eventId: id,
      eventStatus: "confirmed",
      htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
      iCalUID: `${id}@google.com`,
      start: meeting.start,
      end: meeting.end,
      meetUrl: MEET_URL,
      meetStatus: "success",
    });
    fitsContract(out, createContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r.method).toBe("POST");
    expect(r.path).toBe("/calendar/v3/calendars/team%40example.com/events");
    expect(r.query.get("conferenceDataVersion")).toBe("1");
    expect(r.query.get("sendUpdates")).toBe("all");
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(r.body).toEqual({
      id,
      summary: "Kickoff",
      start: meeting.start,
      end: meeting.end,
      attendees: [{ email: "ana@example.com" }],
      conferenceData: { createRequest: { requestId: "run_1:schedule", conferenceSolutionKey: { type: "hangoutsMeet" } } },
    });
  });

  test("the same step again: Google answers 409 and the node reads the event it made, never a second one", async () => {
    const first = await createEvent(meeting, ctx());
    const again = await createEvent(meeting, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toEqual({ ...first, status: "existing" });
    expect(fake.events.size).toBe(1);
    expect(fake.requests.map((r) => r.method)).toEqual(["POST", "POST", "GET"]);
    expect(fake.requests[2]!.path).toBe(`/calendar/v3/calendars/team%40example.com/events/${first.eventId}`);
  });

  test("an all-day event without Meet, on the primary calendar", async () => {
    const out = await createEvent({ summary: "Holiday", start: { date: "2026-12-25" }, end: { date: "2026-12-26" } }, ctx());
    expect(out).toMatchObject({ status: "created", start: { date: "2026-12-25" } });
    expect(out.meetUrl).toBeUndefined();
    expect(fake.requests[0]!.path).toBe("/calendar/v3/calendars/primary/events");
    expect(fake.requests[0]!.body.conferenceData).toBeUndefined();
  });

  test("outside a run (no stepKey) it still sends an id of its own", async () => {
    const out = await createEvent({ ...meeting, meet: false }, ctx({ stepKey: null, stepStarts: null }));
    expect(out.eventId).toMatch(/^[0-9a-f]{32}$/);
  });

  test("no token in the connection: a configuration error, nothing sent", async () => {
    const e: any = await createEvent(meeting, ctx({ connections: { calendar: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("start and end of different kinds: invalid_input before calling", async () => {
      const e = await failure(createEvent({ ...meeting, end: { date: "2026-12-22" } }, ctx()), createContract);
      expect(e.code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("Google's 400: invalid_input in Google's words", async () => {
      fake.script({ path: "/calendar/v3/calendars/*/events", status: 400, body: { error: { code: 400, message: "Bad Request", errors: [{ reason: "badRequest" }] } } });
      expect(await failure(createEvent(meeting, ctx()), createContract)).toMatchObject({ code: "invalid_input", message: "Bad Request" });
    });

    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      const e = await failure(createEvent(meeting, withToken("ya29.wrong-token")), createContract, "ya29.wrong-token");
      expect(e.code).toBe("unauthorized");
    });

    test("a token without the calendar scope: forbidden", async () => {
      expect((await failure(createEvent(meeting, withToken(NO_SCOPE_TOKEN)), createContract, NO_SCOPE_TOKEN)).code).toBe("forbidden");
    });

    test("an unknown calendar: not_found", async () => {
      expect((await failure(createEvent({ ...meeting, calendarId: "nobody@example.com" }, ctx()), createContract)).code).toBe("not_found");
    });

    test("409 and the event cannot be read back: conflict", async () => {
      fake.script({ path: "/calendar/v3/calendars/*/events", method: "POST", status: 409, body: { error: { code: 409, message: "The requested identifier already exists." } } });
      expect((await failure(createEvent(meeting, ctx()), createContract)).code).toBe("conflict");
    });

    test("403 quotaExceeded: quota_exceeded", async () => {
      fake.script({ path: "/calendar/v3/calendars/*/events", status: 403, body: { error: { code: 403, message: "Calendar usage limits exceeded.", errors: [{ domain: "usageLimits", reason: "quotaExceeded" }] } } });
      expect((await failure(createEvent(meeting, ctx()), createContract)).code).toBe("quota_exceeded");
    });

    test("403 rateLimitExceeded and 429: rate_limited, with Retry-After when given", async () => {
      fake.script({ path: "/calendar/v3/calendars/*/events", status: 403, body: { error: { code: 403, message: "Rate Limit Exceeded", errors: [{ reason: "rateLimitExceeded" }] } } });
      expect((await failure(createEvent(meeting, ctx()), createContract)).code).toBe("rate_limited");
      fake.script({ path: "/calendar/v3/calendars/*/events", status: 429, body: { error: { code: 429, message: "Too Many Requests" } } });
      expect((await failure(createEvent(meeting, ctx()), createContract)).message).toContain("retry after");
    });

    test("a 5xx: upstream_unavailable, the event may have been created", async () => {
      fake.script({ path: "/calendar/v3/calendars/*/events", status: 503 });
      const e = await failure(createEvent(meeting, ctx()), createContract);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("may have been created");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/calendar/v3/calendars/*/events", drop: true });
      expect((await failure(createEvent(meeting, ctx()), createContract)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable, nothing was sent", async () => {
      const e = await failure(createEvent(meeting, withToken(FAKE_TOKEN, "http://127.0.0.1:1")), createContract);
      expect(e).toMatchObject({ code: "upstream_unavailable" });
      expect(e.message).toContain("nothing was sent");
    });

    test("no answer in time: timeout", async () => {
      const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
      const was = limits.timeoutMs;
      limits.timeoutMs = 100;
      try {
        const e = await failure(createEvent(meeting, withToken(FAKE_TOKEN, `http://127.0.0.1:${slow.port}`)), createContract);
        expect(e.code).toBe("timeout");
      } finally {
        limits.timeoutMs = was;
        slow.stop(true);
      }
    });
  });
});

describe("freebusy", () => {
  const ask = { timeMin: "2026-12-21T00:00:00Z", timeMax: "2026-12-22T00:00:00Z", calendarIds: [CALENDAR, "primary", "nobody@example.com"] };

  test("answers each calendar's busy intervals and Google's per-calendar errors", async () => {
    const out = await freebusy({ ...ask, timeZone: "UTC" }, ctx());
    expect(out).toEqual({
      timeMin: ask.timeMin,
      timeMax: ask.timeMax,
      calendars: [
        { id: CALENDAR, busy: BUSY, errors: [] },
        { id: "primary", busy: [], errors: [] },
        { id: "nobody@example.com", busy: [], errors: [{ domain: "global", reason: "notFound" }] },
      ],
    });
    fitsContract(out, freebusyContract);
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/calendar/v3/freeBusy",
      body: { timeMin: ask.timeMin, timeMax: ask.timeMax, timeZone: "UTC", items: ask.calendarIds.map((id) => ({ id })) },
    });
  });

  test("timeMin after timeMax: invalid_input before calling", async () => {
    const e = await failure(freebusy({ ...ask, timeMin: ask.timeMax, timeMax: ask.timeMin }, ctx()), freebusyContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong token: unauthorized; no scope: forbidden", async () => {
    expect((await failure(freebusy(ask, withToken("ya29.wrong")), freebusyContract, "ya29.wrong")).code).toBe("unauthorized");
    expect((await failure(freebusy(ask, withToken(NO_SCOPE_TOKEN)), freebusyContract, NO_SCOPE_TOKEN)).code).toBe("forbidden");
  });

  test("403 dailyLimitExceeded: quota_exceeded; 429: rate_limited; 500: upstream_unavailable", async () => {
    fake.script(
      { path: "/calendar/v3/freeBusy", status: 403, body: { error: { code: 403, message: "Daily Limit Exceeded", errors: [{ reason: "dailyLimitExceeded" }] } } },
      { path: "/calendar/v3/freeBusy", status: 429, body: { error: { code: 429, message: "Too Many Requests" } } },
      { path: "/calendar/v3/freeBusy", status: 500 },
    );
    expect((await failure(freebusy(ask, ctx()), freebusyContract)).code).toBe("quota_exceeded");
    expect((await failure(freebusy(ask, ctx()), freebusyContract)).code).toBe("rate_limited");
    expect((await failure(freebusy(ask, ctx()), freebusyContract)).code).toBe("upstream_unavailable");
  });

  test("Google's 400: invalid_input", async () => {
    fake.script({ path: "/calendar/v3/freeBusy", status: 400, body: { error: { code: 400, message: "Bad Request" } } });
    expect((await failure(freebusy(ask, ctx()), freebusyContract)).code).toBe("invalid_input");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(freebusy(ask, withToken(FAKE_TOKEN, "http://127.0.0.1:1")), freebusyContract)).code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout", async () => {
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    const was = limits.timeoutMs;
    limits.timeoutMs = 100;
    try {
      expect((await failure(freebusy(ask, withToken(FAKE_TOKEN, `http://127.0.0.1:${slow.port}`)), freebusyContract)).code).toBe("timeout");
    } finally {
      limits.timeoutMs = was;
      slow.stop(true);
    }
  });
});
