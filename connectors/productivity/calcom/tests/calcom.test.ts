// calcom nodes against the fake Cal.com API v2 and its webhook signer: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, WEBHOOK_SECRET, sign, startFakeCalcom } from "../fake/server";
import listContract from "../nodes/v1/calcom/list-bookings/list-bookings.contract.json";
import listBookings from "../nodes/v1/calcom/list-bookings/list-bookings";
import verifyContract from "../nodes/v1/calcom/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/calcom/verify-webhook/verify-webhook";
import { limits } from "../nodes/v1/calcom/lib/client";

const fake = startFakeCalcom();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (calcom: Record<string, unknown> = { apiKey: FAKE_KEY, webhookSecret: WEBHOOK_SECRET, apiBase: fake.url }) => ({
  runId: "run_1",
  stepKey: "run_1:list",
  attempt: 1,
  stepStarts: 1,
  connections: { calcom },
});

async function failure(p: Promise<unknown>, key = FAKE_KEY) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(listContract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(key);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("list-bookings", () => {
  test("asks with the key, cal-api-version and every filter, and maps the bookings", async () => {
    const out = await listBookings(
      { status: ["upcoming", "unconfirmed"], attendeeEmail: "bia@example.com", eventTypeId: 50, afterStart: "2026-12-01T00:00:00Z", beforeEnd: "2027-01-01T00:00:00Z", sortStart: "asc", take: 10 },
      ctx(),
    );
    expect(out).toEqual({
      bookings: [
        {
          id: 1,
          uid: "uid-1",
          title: "Meeting 1",
          status: "accepted",
          start: "2026-12-21T13:00:00.000Z",
          end: "2026-12-21T13:30:00.000Z",
          duration: 30,
          eventTypeId: 50,
          meetingUrl: "https://app.cal.com/video/uid-1",
          location: "https://app.cal.com/video/uid-1",
          attendees: [{ name: "bia", email: "bia@example.com", timeZone: "America/Sao_Paulo" }],
          hosts: [{ name: "Ana", email: "ana@example.com" }],
        },
      ],
      totalItems: 1,
      hasNextPage: false,
    });
    fitsContract(out, listContract);
    fitsContract(out.bookings[0]!, { output: listContract.output.properties.bookings.items });
    const r = fake.requests[0]!;
    expect(r.method).toBe("GET");
    expect(r.path).toBe("/v2/bookings");
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(r.headers.get("cal-api-version")).toBe("2024-08-13");
    expect(Object.fromEntries(r.query)).toEqual({
      take: "10",
      skip: "0",
      status: "upcoming,unconfirmed",
      attendeeEmail: "bia@example.com",
      eventTypeId: "50",
      afterStart: "2026-12-01T00:00:00Z",
      beforeEnd: "2027-01-01T00:00:00Z",
      sortStart: "asc",
    });
  });

  test("pages: nextSkip while Cal.com says there is a next page", async () => {
    const first = await listBookings({ take: 2 }, ctx());
    expect(first.bookings.map((b) => b.id)).toEqual([5, 1]);
    expect(first).toMatchObject({ totalItems: 5, hasNextPage: true, nextSkip: 2 });
    const last = await listBookings({ take: 2, skip: 4 }, ctx());
    expect(last.bookings.map((b) => b.id)).toEqual([4]);
    expect(last.hasNextPage).toBe(false);
    expect(last.nextSkip).toBeUndefined();
  });

  test("no apiKey: a configuration error, nothing sent", async () => {
    const e: any = await listBookings({}, ctx({ apiBase: fake.url })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("afterStart after beforeEnd: invalid_input before calling", async () => {
      expect((await failure(listBookings({ afterStart: "2026-12-22T00:00:00Z", beforeEnd: "2026-12-21T00:00:00Z" }, ctx()))).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("Cal.com's 400: invalid_input in its words", async () => {
      expect(await failure(listBookings({ take: 251 }, ctx()))).toMatchObject({ code: "invalid_input", message: "take must not be greater than 250" });
    });

    test("a wrong key: unauthorized, and the message does not carry it", async () => {
      expect((await failure(listBookings({}, ctx({ apiKey: "cal_live_wrongkey", apiBase: fake.url })), "cal_live_wrongkey")).code).toBe("unauthorized");
    });

    test("403: forbidden; 404: not_found", async () => {
      fake.script(
        { path: "/v2/bookings", status: 403, body: { status: "error", error: { code: "ForbiddenException", message: "Forbidden resource" } } },
        { path: "/v2/bookings", status: 404, body: { status: "error", error: { code: "NotFoundException", message: "Event type not found" } } },
      );
      expect((await failure(listBookings({}, ctx()))).code).toBe("forbidden");
      expect((await failure(listBookings({}, ctx()))).code).toBe("not_found");
    });

    test("429: rate_limited with Retry-After", async () => {
      fake.script({ path: "/v2/bookings", status: 429, body: { status: "error", error: { code: "ThrottlerException", message: "Too Many Requests" } } });
      const e = await failure(listBookings({}, ctx()));
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });

    test("a 5xx, a dropped connection, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/v2/bookings", status: 502 }, { path: "/v2/bookings", drop: true, times: 2 });
      expect((await failure(listBookings({}, ctx()))).code).toBe("upstream_unavailable");
      expect((await failure(listBookings({}, ctx()))).code).toBe("upstream_unavailable");
      expect((await failure(listBookings({}, ctx({ apiKey: FAKE_KEY, apiBase: "http://127.0.0.1:1" })))).code).toBe("upstream_unavailable");
    });

    test("no answer in time: timeout", async () => {
      const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
      const was = limits.timeoutMs;
      limits.timeoutMs = 100;
      try {
        expect((await failure(listBookings({}, ctx({ apiKey: FAKE_KEY, apiBase: `http://127.0.0.1:${slow.port}` })))).code).toBe("timeout");
      } finally {
        limits.timeoutMs = was;
        slow.stop(true);
      }
    });
  });
});

describe("verify-webhook", () => {
  const body = JSON.stringify({
    triggerEvent: "BOOKING_CANCELLED",
    createdAt: "2026-12-20T12:00:00.000Z",
    payload: { uid: "uid-3", title: "Meeting 3", status: "CANCELLED", attendees: [{ email: "bia@example.com" }] },
  });

  test("a signature over the raw body verifies, answering the event and its payload", async () => {
    const out = await verifyWebhook({ payload: body, signature: sign(body) }, ctx());
    expect(out).toEqual({ valid: true, event: "BOOKING_CANCELLED", createdAt: "2026-12-20T12:00:00.000Z", payload: JSON.parse(body).payload });
    fitsContract(out, verifyContract);
  });

  test("an upper-case hex or a sha256= prefix still verifies", async () => {
    expect((await verifyWebhook({ payload: body, signature: sign(body).toUpperCase() }, ctx())).valid).toBe(true);
    expect((await verifyWebhook({ payload: body, signature: `sha256=${sign(body)}` }, ctx())).valid).toBe(true);
  });

  test("a changed body, another secret, a re-serialized body, no or a malformed signature: valid false and nothing else", async () => {
    const pretty = JSON.stringify(JSON.parse(body), null, 2);
    for (const [payload, signature] of [
      [body.replace("Meeting 3", "Meeting 9"), sign(body)],
      [body, sign(body, "another-secret")],
      [pretty, sign(body)],
      [body, null],
      [body, "abc"],
    ] as [string, string | null][]) {
      expect(await verifyWebhook({ payload, signature }, ctx())).toEqual({ valid: false });
    }
  });

  test("no webhookSecret: a configuration error", async () => {
    const e: any = await verifyWebhook({ payload: body, signature: sign(body) }, ctx({ apiKey: FAKE_KEY })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  });

  test("it calls nothing", async () => {
    await verifyWebhook({ payload: body, signature: sign(body) }, ctx());
    expect(fake.requests).toHaveLength(0);
  });
});
