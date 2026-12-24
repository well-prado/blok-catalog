// The iterable nodes against the fake Iterable: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertUser from "../nodes/v1/iterable/upsert-user/upsert-user";
import upsertUserContract from "../nodes/v1/iterable/upsert-user/upsert-user.contract.json";
import trackEvent from "../nodes/v1/iterable/track-event/track-event";
import trackEventContract from "../nodes/v1/iterable/track-event/track-event.contract.json";
import sendEmail from "../nodes/v1/iterable/send-email/send-email";
import sendEmailContract from "../nodes/v1/iterable/send-email/send-email.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-iterable-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { iterable: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("iterable/upsert-user@1", () => {
  const input = { email: "ada@example.com", fields: { plan: "pro" } };

  test("POST /api/users/update: what it sends and what it answers", async () => {
    const out = await upsertUser(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, upsertUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/users/update");
    expect(req.body).toEqual({ email: "ada@example.com", dataFields: { plan: "pro" } });
  });
});

describe("iterable/track-event@1", () => {
  const input = { event: "Signed up", email: "ada@example.com", eventId: "e1" };

  test("POST /api/events/track: what it sends and what it answers", async () => {
    const out = await trackEvent(input as any, ctx());
    expect(out).toEqual({ tracked: true } as any);
    fits(out, trackEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/events/track");
    expect(req.body).toEqual({ eventName: "Signed up", email: "ada@example.com", id: "e1" });
  });
});

describe("iterable/send-email@1", () => {
  const input = { campaignId: 77, email: "ada@example.com", fields: { code: "1234" } };

  test("POST /api/email/target: what it sends and what it answers", async () => {
    const out = await sendEmail(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, sendEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/email/target");
    expect(req.body).toEqual({ campaignId: 77, recipientEmail: "ada@example.com", dataFields: { code: "1234" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendEmail(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendEmailContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertUser, { email: "ada@example.com", fields: { plan: "pro" } }, upsertUserContract, "/api/users/update"],
  [trackEvent, { event: "Signed up", email: "ada@example.com", eventId: "e1" }, trackEventContract, "/api/events/track"],
  [sendEmail, { campaignId: 77, email: "ada@example.com", fields: { code: "1234" } }, sendEmailContract, "/api/email/target"],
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
    const e: any = await run(input, ctx({ connections: { iterable: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
