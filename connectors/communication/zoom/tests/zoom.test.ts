// The zoom nodes against the fake Zoom: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createMeeting from "../nodes/v1/zoom/create-meeting/create-meeting";
import createMeetingContract from "../nodes/v1/zoom/create-meeting/create-meeting.contract.json";
import deleteMeeting from "../nodes/v1/zoom/delete-meeting/delete-meeting";
import deleteMeetingContract from "../nodes/v1/zoom/delete-meeting/delete-meeting.contract.json";
import listMeetings from "../nodes/v1/zoom/list-meetings/list-meetings";
import listMeetingsContract from "../nodes/v1/zoom/list-meetings/list-meetings.contract.json";
import verifyWebhook from "../nodes/v1/zoom/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/zoom/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-zoom-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { zoom: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("zoom/create-meeting@1", () => {
  const input = { topic: "Demo", startsAt: "2027-01-10T14:00:00", timeZone: "America/Sao_Paulo", minutes: 30 };

  test("POST /v2/users/me/meetings: what it sends and what it answers", async () => {
    const out = await createMeeting(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "85746065", joinUrl: "https://zoom.us/j/85746065", startUrl: "https://zoom.us/s/85746065", password: "pw" } as any);
    fits(out, createMeetingContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/users/me/meetings");
    expect(req.body).toEqual({ type: 2, topic: "Demo", start_time: "2027-01-10T14:00:00", duration: 30, timezone: "America/Sao_Paulo", settings: {} });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createMeeting(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createMeetingContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("zoom/delete-meeting@1", () => {
  const input = { meetingId: "85746065", notify: true };

  test("DELETE /v2/meetings/85746065: what it sends and what it answers", async () => {
    const out = await deleteMeeting(input as any, ctx());
    expect(out).toEqual({ id: "85746065" } as any);
    fits(out, deleteMeetingContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/v2/meetings/85746065");
    expect(Object.fromEntries(req.query)).toEqual({ cancel_meeting_reminder: "true" });
  });
});

describe("zoom/list-meetings@1", () => {
  const input = {};

  test("GET /v2/users/me/meetings: what it sends and what it answers", async () => {
    const out = await listMeetings(input as any, ctx());
    expect(out).toEqual({ meetings: [ { id: "85", topic: "Demo", startsAt: "2027-01-10T17:00:00Z", minutes: 30, joinUrl: "https://zoom.us/j/85" } ], cursor: null } as any);
    fits(out, listMeetingsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/users/me/meetings");
    expect(Object.fromEntries(req.query)).toEqual({ type: "scheduled", page_size: "30" });
  });
});

describe("zoom/verify-webhook@1", () => {
  const at = { now: 1739923528000, connections: { zoom: { ...conn, webhookSecret: "fake-hook-secret" } } };

  test("a fresh signed event", async () => {
    const body = "{\"event\":\"meeting.started\"}";
    const signature = "v0=d34cdeb3209d8fd8b3734a8da82bba5aa27c918e1bb5993bba1d156fd6b5ed90";
    const out = await verifyWebhook({ signature, timestamp: "1739923528", body }, ctx(at));
    expect(out).toEqual({ type: "meeting.started", event: { event: "meeting.started" }, validation: null });
  });

  test("URL validation: the reply Zoom expects", async () => {
    const body = '{"event":"endpoint.url_validation","payload":{"plainToken":"abc"}}';
    const out = await verifyWebhook({ signature: "v0=90ab4687e404dbc47138a6a79270023515e9f8a7ae99b7eae30704dde2963567", timestamp: "1739923528", body }, ctx(at));
    expect(out.validation).toEqual({ plainToken: "abc", encryptedToken: "07e9e2fb1fc30b41fd4a30b42b2fe29be751cf561125d02b368644300cb7b6d7" });
  });

  test("more than 5 minutes old: invalid_signature", async () => {
    const late = verifyWebhook({ signature: "v0=429546751aa06491a72e274a77dff67031a7eef1ee21fdf73480b0ad27793c57", timestamp: "1739923528", body: '{"event":"meeting.started","payload":{"object":{"id":"85"}}}' }, ctx({ ...at, now: at.now + 301_000 }));
    expect((await failure(late, verifyWebhookContract, conn)).code).toBe("invalid_signature");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createMeeting, { topic: "Demo", startsAt: "2027-01-10T14:00:00", timeZone: "America/Sao_Paulo", minutes: 30 }, createMeetingContract, "/v2/users/me/meetings"],
  [deleteMeeting, { meetingId: "85746065", notify: true }, deleteMeetingContract, "/v2/meetings/85746065"],
  [listMeetings, {}, listMeetingsContract, "/v2/users/me/meetings"],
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
    const e: any = await run(input, ctx({ connections: { zoom: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
