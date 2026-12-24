// The marketstack nodes against the fake marketstack: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import latestPrices from "../nodes/v1/marketstack/latest-prices/latest-prices";
import latestPricesContract from "../nodes/v1/marketstack/latest-prices/latest-prices.contract.json";
import priceHistory from "../nodes/v1/marketstack/price-history/price-history";
import priceHistoryContract from "../nodes/v1/marketstack/price-history/price-history.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessKey: "fake-marketstack-accesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { marketstack: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("marketstack/latest-prices@1", () => {
  const input = { symbols: [ "AAPL" ] };

  test("GET /eod/latest: what it sends and what it answers", async () => {
    const out = await latestPrices(input as any, ctx());
    expect(out).toEqual({ prices: [ { symbol: "AAPL", name: "Apple Inc", exchange: "XNAS", date: "2026-01-02T00:00:00+0000", currency: "usd", open: 270.1, high: 274.5, low: 269.2, close: 273.4, volume: 41000000, adjustedClose: 273.4 } ] } as any);
    fits(out, latestPricesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/eod/latest");
    expect(Object.fromEntries(req.query)).toEqual({ symbols: "AAPL", limit: "1", access_key: "fake-marketstack-accesskey" });
  });

  test.each([["invalid_access_key", 401, "unauthorized"], ["usage_limit_reached", 429, "quota_exceeded"]])("%s: its code", async (code, status, want) => {
    fake.script({ path: "/eod/latest", status, body: { error: { code, message: "no" } } });
    expect((await failure(latestPrices(input as any, ctx()), latestPricesContract, conn)).code).toBe(want);
  });
});

describe("marketstack/price-history@1", () => {
  const input = { symbol: "AAPL", from: "2026-01-01" };

  test("GET /eod: what it sends and what it answers", async () => {
    const out = await priceHistory(input as any, ctx());
    expect(out).toEqual({ prices: [ { symbol: "AAPL", name: "Apple Inc", exchange: "XNAS", date: "2026-01-02T00:00:00+0000", currency: "usd", open: 270.1, high: 274.5, low: 269.2, close: 273.4, volume: 41000000, adjustedClose: 273.4 } ], total: 1 } as any);
    fits(out, priceHistoryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/eod");
    expect(Object.fromEntries(req.query)).toEqual({ symbols: "AAPL", date_from: "2026-01-01", sort: "DESC", limit: "100", access_key: "fake-marketstack-accesskey" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [latestPrices, { symbols: [ "AAPL" ] }, latestPricesContract, "/eod/latest"],
  [priceHistory, { symbol: "AAPL", from: "2026-01-01" }, priceHistoryContract, "/eod"],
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
    const e: any = await run(input, ctx({ connections: { marketstack: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
