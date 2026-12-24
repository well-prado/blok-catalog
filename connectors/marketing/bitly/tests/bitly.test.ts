// The bitly nodes against the fake Bitly: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import shorten from "../nodes/v1/bitly/shorten/shorten";
import shortenContract from "../nodes/v1/bitly/shorten/shorten.contract.json";
import countClicks from "../nodes/v1/bitly/count-clicks/count-clicks";
import countClicksContract from "../nodes/v1/bitly/count-clicks/count-clicks.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-bitly-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { bitly: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("bitly/shorten@1", () => {
  const input = { url: "https://example.com/a?b=1" };

  test("POST /shorten: what it sends and what it answers", async () => {
    const out = await shorten(input as any, ctx());
    expect(out).toEqual({ id: "bit.ly/abc", url: "https://bit.ly/abc" } as any);
    fits(out, shortenContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/shorten");
    expect(req.body).toEqual({ long_url: "https://example.com/a?b=1" });
  });
});

describe("bitly/count-clicks@1", () => {
  const input = { id: "https://bit.ly/abc", days: 7 };

  test("GET /bitlinks/bit.ly/abc/clicks/summary: what it sends and what it answers", async () => {
    const out = await countClicks(input as any, ctx());
    expect(out).toEqual({ clicks: 42 } as any);
    fits(out, countClicksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/bitlinks/bit.ly/abc/clicks/summary");
    expect(Object.fromEntries(req.query)).toEqual({ unit: "day", units: "7" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [shorten, { url: "https://example.com/a?b=1" }, shortenContract, "/shorten"],
  [countClicks, { id: "https://bit.ly/abc", days: 7 }, countClicksContract, "/bitlinks/bit.ly/abc/clicks/summary"],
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
    const e: any = await run(input, ctx({ connections: { bitly: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
