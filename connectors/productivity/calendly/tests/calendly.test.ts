// The calendly nodes against the fake Calendly: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listEventTypes from "../nodes/v1/calendly/list-event-types/list-event-types";
import listEventTypesContract from "../nodes/v1/calendly/list-event-types/list-event-types.contract.json";
import listFreeTimes from "../nodes/v1/calendly/list-free-times/list-free-times";
import listFreeTimesContract from "../nodes/v1/calendly/list-free-times/list-free-times.contract.json";
import bookEvent from "../nodes/v1/calendly/book-event/book-event";
import bookEventContract from "../nodes/v1/calendly/book-event/book-event.contract.json";
import listEvents from "../nodes/v1/calendly/list-events/list-events";
import listEventsContract from "../nodes/v1/calendly/list-events/list-events.contract.json";
import listInvitees from "../nodes/v1/calendly/list-invitees/list-invitees";
import listInviteesContract from "../nodes/v1/calendly/list-invitees/list-invitees.contract.json";
import cancelEvent from "../nodes/v1/calendly/cancel-event/cancel-event";
import cancelEventContract from "../nodes/v1/calendly/cancel-event/cancel-event.contract.json";
import createBookingLink from "../nodes/v1/calendly/create-booking-link/create-booking-link";
import createBookingLinkContract from "../nodes/v1/calendly/create-booking-link/create-booking-link.contract.json";
import verifyWebhook from "../nodes/v1/calendly/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/calendly/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-calendly-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { calendly: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("calendly/list-event-types@1", () => {
  const input = {};

  test("GET /event_types: what it sends and what it answers", async () => {
    const out = await listEventTypes(input as any, ctx());
    expect(out).toEqual({ eventTypes: [ { eventTypeUri: "https://api.calendly.com/event_types/t1", name: "Intro", minutes: 30, url: "https://calendly.com/ada/intro", active: true } ], pageToken: null } as any);
    fits(out, listEventTypesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/event_types");
    expect(Object.fromEntries(req.query)).toEqual({ user: "https://api.calendly.com/users/u1", count: "20" });
  });
});

describe("calendly/list-free-times@1", () => {
  const input = { eventTypeUri: "https://api.calendly.com/event_types/t1", from: "2027-01-10T00:00:00Z", to: "2027-01-12T00:00:00Z" };

  test("GET /event_type_available_times: what it sends and what it answers", async () => {
    const out = await listFreeTimes(input as any, ctx());
    expect(out).toEqual({ times: [ { startsAt: "2027-01-10T12:00:00.000000Z", url: "https://calendly.com/ada/intro/x", places: 1 } ] } as any);
    fits(out, listFreeTimesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/event_type_available_times");
    expect(Object.fromEntries(req.query)).toEqual({ event_type: "https://api.calendly.com/event_types/t1", start_time: "2027-01-10T00:00:00Z", end_time: "2027-01-12T00:00:00Z" });
  });
});

describe("calendly/book-event@1", () => {
  const input = { eventTypeUri: "https://api.calendly.com/event_types/t1", startsAt: "2027-01-10T12:00:00Z", name: "Ana", email: "ana@example.com", timezone: "America/Sao_Paulo" };

  test("POST /invitees: what it sends and what it answers", async () => {
    const out = await bookEvent(input as any, ctx());
    expect(out).toEqual({ status: "booked", eventUri: "e1", inviteeUri: "i1", cancelUrl: "https://calendly.com/c", rescheduleUrl: "https://calendly.com/r" } as any);
    fits(out, bookEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/invitees");
    expect(req.body).toEqual({ event_type: "https://api.calendly.com/event_types/t1", start_time: "2027-01-10T12:00:00Z", invitee: { name: "Ana", email: "ana@example.com", timezone: "America/Sao_Paulo" } });
  });

  test("a step that has started before sends nothing: maybe_booked", async () => {
    const out = await bookEvent(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_booked");
    fits(out, bookEventContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("calendly/list-events@1", () => {
  const input = { from: "2027-01-01T00:00:00Z", everyone: true };

  test("GET /scheduled_events: what it sends and what it answers", async () => {
    const out = await listEvents(input as any, ctx());
    expect(out).toEqual({ events: [ { eventUri: "e1", name: "Intro", eventStatus: "active", startsAt: "2027-01-10T12:00:00.000000Z", endsAt: "2027-01-10T12:00:00.000000Z", location: "https://zoom.us/j/1", hosts: [ "ada@example.com" ], invitees: 1, eventTypeUri: null, cancelReason: null } ], pageToken: "p2" } as any);
    fits(out, listEventsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/scheduled_events");
    expect(Object.fromEntries(req.query)).toEqual({ organization: "https://api.calendly.com/organizations/o1", min_start_time: "2027-01-01T00:00:00Z", sort: "start_time:asc", count: "20" });
  });
});

describe("calendly/list-invitees@1", () => {
  const input = { eventUri: "https://api.calendly.com/scheduled_events/e1" };

  test("GET /scheduled_events/e1/invitees: what it sends and what it answers", async () => {
    const out = await listInvitees(input as any, ctx());
    expect(out).toEqual({ invitees: [ { inviteeUri: "i1", name: "Ana", email: "ana@example.com", inviteeStatus: "active", timezone: "America/Sao_Paulo", answers: [ { question: "Topic?", answer: "BLOK" } ], cancelUrl: "https://calendly.com/c", rescheduleUrl: "https://calendly.com/r", noShow: false } ], pageToken: null } as any);
    fits(out, listInviteesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/scheduled_events/e1/invitees");
    expect(Object.fromEntries(req.query)).toEqual({ count: "20" });
  });
});

describe("calendly/cancel-event@1", () => {
  const input = { eventUri: "https://api.calendly.com/scheduled_events/e1", reason: "Sick" };

  test("POST /scheduled_events/e1/cancellation: what it sends and what it answers", async () => {
    const out = await cancelEvent(input as any, ctx());
    expect(out).toEqual({ status: "canceled" } as any);
    fits(out, cancelEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/scheduled_events/e1/cancellation");
    expect(req.body).toEqual({ reason: "Sick" });
  });
});

describe("calendly/create-booking-link@1", () => {
  const input = { eventTypeUri: "https://api.calendly.com/event_types/t1" };

  test("POST /scheduling_links: what it sends and what it answers", async () => {
    const out = await createBookingLink(input as any, ctx());
    expect(out).toEqual({ url: "https://calendly.com/d/abc" } as any);
    fits(out, createBookingLinkContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/scheduling_links");
    expect(req.body).toEqual({ max_event_count: 1, owner: "https://api.calendly.com/event_types/t1", owner_type: "EventType" });
  });
});

describe("calendly/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { calendly: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"t=1770000000,v1=cc89f74b285e00d09bd8b893ef5b82f6c9eabf73e5098db1e038d0257f0f5d74","body":"{\"event\":\"invitee.created\",\"created_at\":\"2026-12-24T00:00:00.000000Z\",\"payload\":{\"email\":\"ana@example.com\",\"name\":\"Ana\",\"uri\":\"x\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"invitee.created","at":"2026-12-24T00:00:00.000000Z","payload":{"email":"ana@example.com","name":"Ana","uri":"x"}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listEventTypes, {}, listEventTypesContract, "/users/me"],
  [listFreeTimes, { eventTypeUri: "https://api.calendly.com/event_types/t1", from: "2027-01-10T00:00:00Z", to: "2027-01-12T00:00:00Z" }, listFreeTimesContract, "/event_type_available_times"],
  [bookEvent, { eventTypeUri: "https://api.calendly.com/event_types/t1", startsAt: "2027-01-10T12:00:00Z", name: "Ana", email: "ana@example.com", timezone: "America/Sao_Paulo" }, bookEventContract, "/invitees"],
  [listEvents, { from: "2027-01-01T00:00:00Z", everyone: true }, listEventsContract, "/scheduled_events"],
  [listInvitees, { eventUri: "https://api.calendly.com/scheduled_events/e1" }, listInviteesContract, "/scheduled_events/e1/invitees"],
  [cancelEvent, { eventUri: "https://api.calendly.com/scheduled_events/e1", reason: "Sick" }, cancelEventContract, "/scheduled_events/e1/cancellation"],
  [createBookingLink, { eventTypeUri: "https://api.calendly.com/event_types/t1" }, createBookingLinkContract, "/scheduling_links"],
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
    const e: any = await run(input, ctx({ connections: { calendly: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
