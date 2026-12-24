// The segment nodes against the fake Segment: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import track from "../nodes/v1/segment/track/track";
import trackContract from "../nodes/v1/segment/track/track.contract.json";
import identify from "../nodes/v1/segment/identify/identify";
import identifyContract from "../nodes/v1/segment/identify/identify.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { writeKey: "fake-segment-writekey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { segment: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("segment/track@1", () => {
  const input = { userId: "u1", event: "Order Completed", properties: { total: 12.5 } };

  test("POST /v1/track: what it sends and what it answers", async () => {
    const out = await track(input as any, ctx());
    expect(out).toEqual({ accepted: true } as any);
    fits(out, trackContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/track");
    expect(req.body).toEqual({ userId: "u1", messageId: "run_1:step", event: "Order Completed", properties: { total: 12.5 } });
  });
});

describe("segment/identify@1", () => {
  const input = { userId: "u1", traits: { plan: "pro" } };

  test("POST /v1/identify: what it sends and what it answers", async () => {
    const out = await identify(input as any, ctx());
    expect(out).toEqual({ accepted: true } as any);
    fits(out, identifyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/identify");
    expect(req.body).toEqual({ userId: "u1", messageId: "run_1:step", traits: { plan: "pro" } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [track, { userId: "u1", event: "Order Completed", properties: { total: 12.5 } }, trackContract, "/v1/track"],
  [identify, { userId: "u1", traits: { plan: "pro" } }, identifyContract, "/v1/identify"],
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
    const e: any = await run(input, ctx({ connections: { segment: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
