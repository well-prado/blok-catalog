// The google-calendar nodes against the fake Google Calendar: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/events";
import listEvents from "../nodes/v1/google-calendar/list-events/list-events";
import listEventsContract from "../nodes/v1/google-calendar/list-events/list-events.contract.json";
import updateEvent from "../nodes/v1/google-calendar/update-event/update-event";
import updateEventContract from "../nodes/v1/google-calendar/update-event/update-event.contract.json";
import deleteEvent from "../nodes/v1/google-calendar/delete-event/delete-event";
import deleteEventContract from "../nodes/v1/google-calendar/delete-event/delete-event.contract.json";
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

describe("google-calendar/list-events@1", () => {
  const input = { from: "2027-01-01T00:00:00Z", query: "demo" };

  test("GET /calendar/v3/calendars/primary/events: what it sends and what it answers", async () => {
    const out = await listEvents(input as any, ctx());
    expect(out).toEqual({ events: [ { id: "e1", status: "confirmed", summary: "Demo", description: "", location: "Room 1", start: "2027-01-10T10:00:00-03:00", end: "2027-01-10T11:00:00-03:00", allDay: false, attendees: [ { email: "ana@example.com", response: "accepted" } ], url: "https://calendar/e1", meetUrl: "https://meet/x" } ], cursor: null } as any);
    fits(out, listEventsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/calendar/v3/calendars/primary/events");
    expect(Object.fromEntries(req.query)).toEqual({ singleEvents: "true", orderBy: "startTime", timeMin: "2027-01-01T00:00:00Z", maxResults: "100", q: "demo" });
  });
});

describe("google-calendar/update-event@1", () => {
  const input = { eventId: "e1", location: "Room 1" };

  test("PATCH /calendar/v3/calendars/primary/events/e1: what it sends and what it answers", async () => {
    const out = await updateEvent(input as any, ctx());
    expect(out).toEqual({ id: "e1", status: "confirmed", summary: "Demo", description: "", location: "Room 1", start: "2027-01-10T10:00:00-03:00", end: "2027-01-10T11:00:00-03:00", allDay: false, attendees: [ { email: "ana@example.com", response: "accepted" } ], url: "https://calendar/e1", meetUrl: "https://meet/x" } as any);
    fits(out, updateEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/calendar/v3/calendars/primary/events/e1");
    expect(Object.fromEntries(req.query)).toEqual({ sendUpdates: "none" });
    expect(req.body).toEqual({ location: "Room 1" });
  });
});

describe("google-calendar/delete-event@1", () => {
  const input = { eventId: "e1" };

  test("DELETE /calendar/v3/calendars/primary/events/e1: what it sends and what it answers", async () => {
    const out = await deleteEvent(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/calendar/v3/calendars/primary/events/e1");
    expect(Object.fromEntries(req.query)).toEqual({ sendUpdates: "none" });
  });

  test("already deleted (410): deleted false, no error", async () => {
    fake.script({ path: "/calendar/v3/calendars/primary/events/e1", status: 410, body: refusal(410, "Resource has been deleted") });
    expect(await deleteEvent(input, ctx())).toEqual({ deleted: false });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listEvents, { from: "2027-01-01T00:00:00Z", query: "demo" }, listEventsContract, "/calendar/v3/calendars/primary/events"],
  [updateEvent, { eventId: "e1", location: "Room 1" }, updateEventContract, "/calendar/v3/calendars/primary/events/e1"],
  [deleteEvent, { eventId: "e1" }, deleteEventContract, "/calendar/v3/calendars/primary/events/e1"],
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
