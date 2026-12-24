// The customer-io nodes against the fake Customer.io: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import identify from "../nodes/v1/customer-io/identify/identify";
import identifyContract from "../nodes/v1/customer-io/identify/identify.contract.json";
import trackEvent from "../nodes/v1/customer-io/track-event/track-event";
import trackEventContract from "../nodes/v1/customer-io/track-event/track-event.contract.json";
import sendEmail from "../nodes/v1/customer-io/send-email/send-email";
import sendEmailContract from "../nodes/v1/customer-io/send-email/send-email.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { siteId: "fake-customer-io-siteid", trackKey: "fake-customer-io-trackkey", appKey: "fake-app" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "customer-io": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("customer-io/identify@1", () => {
  const input = { personId: "u1", attributes: { email: "ada@example.com", plan: "pro" } };

  test("PUT /api/v1/customers/u1: what it sends and what it answers", async () => {
    const out = await identify(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, identifyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v1/customers/u1");
    expect(req.body).toEqual({ email: "ada@example.com", plan: "pro" });
  });
});

describe("customer-io/track-event@1", () => {
  const input = { personId: "u1", name: "purchase", data: { total: 12.5 } };

  test("POST /api/v1/customers/u1/events: what it sends and what it answers", async () => {
    const out = await trackEvent(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, trackEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/customers/u1/events");
    expect(req.body).toEqual({ name: "purchase", data: { total: 12.5 } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await trackEvent(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, trackEventContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("customer-io/send-email@1", () => {
  const input = { templateId: "3", to: "ada@example.com", personId: "u1", data: { code: "1234" } };

  test("POST /v1/send/email: what it sends and what it answers", async () => {
    const out = await sendEmail(input as any, ctx({ connections: { "customer-io": { ...conn, ...{ appKey: "fake-app" }, apiBase: fake.url } } }));
    expect(out).toEqual({ status: "sent", deliveryId: "dl1" } as any);
    fits(out, sendEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/send/email");
    expect(req.body).toEqual({ transactional_message_id: "3", to: "ada@example.com", identifiers: { id: "u1" }, message_data: { code: "1234" } });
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
  [identify, { personId: "u1", attributes: { email: "ada@example.com", plan: "pro" } }, identifyContract, "/api/v1/customers/u1"],
  [trackEvent, { personId: "u1", name: "purchase", data: { total: 12.5 } }, trackEventContract, "/api/v1/customers/u1/events"],
  [sendEmail, { templateId: "3", to: "ada@example.com", personId: "u1", data: { code: "1234" } }, sendEmailContract, "/v1/send/email"],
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
    const e: any = await run(input, ctx({ connections: { "customer-io": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
