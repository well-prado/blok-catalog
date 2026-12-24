// The google-calendar nodes against the fake Google Calendar: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/calendars";
import getEvent from "../nodes/v1/google-calendar/get-event/get-event";
import getEventContract from "../nodes/v1/google-calendar/get-event/get-event.contract.json";
import listCalendars from "../nodes/v1/google-calendar/list-calendars/list-calendars";
import listCalendarsContract from "../nodes/v1/google-calendar/list-calendars/list-calendars.contract.json";
import listChangedEvents from "../nodes/v1/google-calendar/list-changed-events/list-changed-events";
import listChangedEventsContract from "../nodes/v1/google-calendar/list-changed-events/list-changed-events.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-calendar-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { calendar: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-calendar/get-event@1", () => {
  const input = { eventId: "e1" };

  test("GET /calendar/v3/calendars/primary/events/e1: what it sends and what it answers", async () => {
    const out = await getEvent(input as any, ctx());
    expect(out).toEqual({ event: { id: "e1", status: "confirmed", summary: "Demo", description: "", location: "", start: "2027-01-10T10:00:00-03:00", end: "2027-01-10T11:00:00-03:00", allDay: false, attendees: [ { email: "ana@example.com", response: "accepted" } ], url: "https://calendar/e1", meetUrl: "https://meet/x", updated: "2026-12-01T00:00:00Z" } } as any);
    fits(out, getEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/calendar/v3/calendars/primary/events/e1");
  });
});

describe("google-calendar/list-calendars@1", () => {
  const input = {};

  test("GET /calendar/v3/users/me/calendarList: what it sends and what it answers", async () => {
    const out = await listCalendars(input as any, ctx());
    expect(out).toEqual({ calendars: [ { id: "me@example.com", name: "Me", primary: true, role: "owner", timeZone: "America/Sao_Paulo" } ] } as any);
    fits(out, listCalendarsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/calendar/v3/users/me/calendarList");
    expect(Object.fromEntries(req.query)).toEqual({ maxResults: "250" });
  });
});

describe("google-calendar/list-changed-events@1", () => {
  const input = { syncToken: "s1" };

  test("GET /calendar/v3/calendars/primary/events: what it sends and what it answers", async () => {
    const out = await listChangedEvents(input as any, ctx());
    expect(out).toEqual({ events: [ { id: "e1", status: "confirmed", summary: "Demo", description: "", location: "", start: "2027-01-10T10:00:00-03:00", end: "2027-01-10T11:00:00-03:00", allDay: false, attendees: [ { email: "ana@example.com", response: "accepted" } ], url: "https://calendar/e1", meetUrl: "https://meet/x", updated: "2026-12-01T00:00:00Z" } ], syncToken: "s2" } as any);
    fits(out, listChangedEventsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/calendar/v3/calendars/primary/events");
    expect(Object.fromEntries(req.query)).toEqual({ maxResults: "2500", singleEvents: "true", syncToken: "s1" });
  });

  test("the first run: the position, no event; an old position: not_found", async () => {
    expect(await listChangedEvents({}, ctx())).toEqual({ events: [], syncToken: "s2" });
    fake.script({ path: "/calendar/v3/calendars/primary/events", status: 410, body: refusal(410, "Sync token is no longer valid") });
    expect((await failure(listChangedEvents(input, ctx()), listChangedEventsContract, conn)).code).toBe("not_found");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getEvent, { eventId: "e1" }, getEventContract, "/calendar/v3/calendars/primary/events/e1"],
  [listCalendars, {}, listCalendarsContract, "/calendar/v3/users/me/calendarList"],
  [listChangedEvents, { syncToken: "s1" }, listChangedEventsContract, "/calendar/v3/calendars/primary/events"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { calendar: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
