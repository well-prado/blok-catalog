// The gotowebinar nodes against the fake GoTo Webinar: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listWebinars from "../nodes/v1/gotowebinar/list-webinars/list-webinars";
import listWebinarsContract from "../nodes/v1/gotowebinar/list-webinars/list-webinars.contract.json";
import getWebinar from "../nodes/v1/gotowebinar/get-webinar/get-webinar";
import getWebinarContract from "../nodes/v1/gotowebinar/get-webinar/get-webinar.contract.json";
import createWebinar from "../nodes/v1/gotowebinar/create-webinar/create-webinar";
import createWebinarContract from "../nodes/v1/gotowebinar/create-webinar/create-webinar.contract.json";
import addRegistrant from "../nodes/v1/gotowebinar/add-registrant/add-registrant";
import addRegistrantContract from "../nodes/v1/gotowebinar/add-registrant/add-registrant.contract.json";
import listRegistrants from "../nodes/v1/gotowebinar/list-registrants/list-registrants";
import listRegistrantsContract from "../nodes/v1/gotowebinar/list-registrants/list-registrants.contract.json";
import listAttendees from "../nodes/v1/gotowebinar/list-attendees/list-attendees";
import listAttendeesContract from "../nodes/v1/gotowebinar/list-attendees/list-attendees.contract.json";
import removeRegistrant from "../nodes/v1/gotowebinar/remove-registrant/remove-registrant";
import removeRegistrantContract from "../nodes/v1/gotowebinar/remove-registrant/remove-registrant.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-gotowebinar-accesstoken", organizerKey: "fake-gotowebinar-organizerkey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { gotowebinar: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("gotowebinar/list-webinars@1", () => {
  const input = { from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z" };

  test("GET /organizers/fake-gotowebinar-organizerkey/webinars: what it sends and what it answers", async () => {
    const out = await listWebinars(input as any, ctx());
    expect(out).toEqual({ webinars: [ { webinarKey: "5678901234567890123", subject: "Demo", description: "", startsAt: "2027-01-10T12:00:00Z", endsAt: "2027-01-10T13:00:00Z", timezone: "America/Sao_Paulo", registrationUrl: "https://attendee.gotowebinar.com/register/1" } ], total: 1, pages: 1 } as any);
    fits(out, listWebinarsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars");
    expect(Object.fromEntries(req.query)).toEqual({ fromTime: "2027-01-01T00:00:00Z", toTime: "2027-02-01T00:00:00Z", page: "0", size: "100" });
  });

  test("no webinar in the dates: none", async () => {
    fake.script({ path: "/organizers/fake-gotowebinar-organizerkey/webinars", body: { page: { size: 100, totalElements: 0, totalPages: 0, number: 0 } } });
    expect(await listWebinars(input as any, ctx())).toEqual({ webinars: [], total: 0, pages: 0 });
  });
});

describe("gotowebinar/get-webinar@1", () => {
  const input = { webinarKey: "5678901234567890123" };

  test("GET /organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123: what it sends and what it answers", async () => {
    const out = await getWebinar(input as any, ctx());
    expect(out).toEqual({ webinar: { webinarKey: "5678901234567890123", subject: "Demo", description: "", startsAt: "2027-01-10T12:00:00Z", endsAt: "2027-01-10T13:00:00Z", timezone: "America/Sao_Paulo", registrationUrl: "https://attendee.gotowebinar.com/register/1" }, registrants: 4, inSession: false } as any);
    fits(out, getWebinarContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123");
  });
});

describe("gotowebinar/create-webinar@1", () => {
  const input = { subject: "Demo", startsAt: "2027-01-10T12:00:00Z", endsAt: "2027-01-10T13:00:00Z" };

  test("POST /organizers/fake-gotowebinar-organizerkey/webinars: what it sends and what it answers", async () => {
    const out = await createWebinar(input as any, ctx());
    expect(out).toEqual({ status: "created", webinarKey: "5678901234567890123" } as any);
    fits(out, createWebinarContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars");
    expect(req.body).toEqual({ subject: "Demo", times: [ { startTime: "2027-01-10T12:00:00Z", endTime: "2027-01-10T13:00:00Z" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createWebinar(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createWebinarContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gotowebinar/add-registrant@1", () => {
  const input = { webinarKey: "5678901234567890123", firstName: "Ana", lastName: "Lima", email: "ana@example.com" };

  test("POST /organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants: what it sends and what it answers", async () => {
    const out = await addRegistrant(input as any, ctx());
    expect(out).toEqual({ registrantKey: "1234567890123456789", joinUrl: "https://global.gotowebinar.com/join/1" } as any);
    fits(out, addRegistrantContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants");
    expect(req.body).toEqual({ firstName: "Ana", lastName: "Lima", email: "ana@example.com" });
  });
});

describe("gotowebinar/list-registrants@1", () => {
  const input = { webinarKey: "5678901234567890123" };

  test("GET /organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants: what it sends and what it answers", async () => {
    const out = await listRegistrants(input as any, ctx());
    expect(out).toEqual({ registrants: [ { registrantKey: "1234567890123456789", firstName: "Ana", lastName: "Lima", email: "ana@example.com", registrantStatus: "APPROVED", registeredAt: "2027-01-01T00:00:00Z", joinUrl: "https://global.gotowebinar.com/join/1" } ] } as any);
    fits(out, listRegistrantsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants");
  });
});

describe("gotowebinar/list-attendees@1", () => {
  const input = { webinarKey: "5678901234567890123" };

  test("GET /organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/attendees: what it sends and what it answers", async () => {
    const out = await listAttendees(input as any, ctx());
    expect(out).toEqual({ attendees: [ { registrantKey: "1234567890123456789", sessionKey: "98765432", firstName: "Ana", lastName: "Lima", email: "ana@example.com", seconds: 3000 } ], total: 1, pages: 1 } as any);
    fits(out, listAttendeesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/attendees");
    expect(Object.fromEntries(req.query)).toEqual({ page: "0", size: "100" });
  });
});

describe("gotowebinar/remove-registrant@1", () => {
  const input = { webinarKey: "5678901234567890123", registrantKey: "12" };

  test("DELETE /organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants/12: what it sends and what it answers", async () => {
    const out = await removeRegistrant(input as any, ctx());
    expect(out).toEqual({ status: "removed" } as any);
    fits(out, removeRegistrantContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants/12");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listWebinars, { from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z" }, listWebinarsContract, "/organizers/fake-gotowebinar-organizerkey/webinars"],
  [getWebinar, { webinarKey: "5678901234567890123" }, getWebinarContract, "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123"],
  [createWebinar, { subject: "Demo", startsAt: "2027-01-10T12:00:00Z", endsAt: "2027-01-10T13:00:00Z" }, createWebinarContract, "/organizers/fake-gotowebinar-organizerkey/webinars"],
  [addRegistrant, { webinarKey: "5678901234567890123", firstName: "Ana", lastName: "Lima", email: "ana@example.com" }, addRegistrantContract, "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants"],
  [listRegistrants, { webinarKey: "5678901234567890123" }, listRegistrantsContract, "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants"],
  [listAttendees, { webinarKey: "5678901234567890123" }, listAttendeesContract, "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/attendees"],
  [removeRegistrant, { webinarKey: "5678901234567890123", registrantKey: "12" }, removeRegistrantContract, "/organizers/fake-gotowebinar-organizerkey/webinars/5678901234567890123/registrants/12"],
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
    const e: any = await run(input, ctx({ connections: { gotowebinar: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
