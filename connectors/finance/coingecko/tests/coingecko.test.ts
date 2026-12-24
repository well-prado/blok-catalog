// The coingecko nodes against the fake CoinGecko: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getPrices from "../nodes/v1/coingecko/get-prices/get-prices";
import getPricesContract from "../nodes/v1/coingecko/get-prices/get-prices.contract.json";
import listMarkets from "../nodes/v1/coingecko/list-markets/list-markets";
import listMarketsContract from "../nodes/v1/coingecko/list-markets/list-markets.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { coingecko: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("coingecko/get-prices@1", () => {
  const input = { coins: [ "bitcoin" ], currencies: [ "brl" ] };

  test("GET /simple/price: what it sends and what it answers", async () => {
    const out = await getPrices(input as any, ctx());
    expect(out).toEqual({ prices: [ { coin: "bitcoin", currency: "brl", price: 272580, change24h: 2.5, updatedAt: 1798113419 } ] } as any);
    fits(out, getPricesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/simple/price");
    expect(Object.fromEntries(req.query)).toEqual({ ids: "bitcoin", vs_currencies: "brl", include_24hr_change: "true", include_last_updated_at: "true" });
  });

  test("an id CoinGecko does not know, which it answers with nothing: not_found", async () => {
    expect((await failure(getPrices({ coins: ["bitcoin", "nope"], currencies: ["brl"] }, ctx()), getPricesContract, conn)).message).toBe("CoinGecko has no coin with the id nope");
  });

  test("a currency it does not price: invalid_input, never a zero", async () => {
    expect((await failure(getPrices({ coins: ["bitcoin"], currencies: ["xyz"] }, ctx()), getPricesContract, conn)).code).toBe("invalid_input");
  });

  test("a paid key goes in its own header", async () => {
    await getPrices(input, ctx({ connections: { coingecko: { proKey: "fake-pro", apiBase: fake.url } } }));
    expect(fake.requests[0]!.headers.get("x-cg-pro-api-key")).toBe("fake-pro");
  });
});

describe("coingecko/list-markets@1", () => {
  const input = { currency: "usd", limit: 1 };

  test("GET /coins/markets: what it sends and what it answers", async () => {
    const out = await listMarkets(input as any, ctx());
    expect(out).toEqual({ coins: [ { id: "bitcoin", symbol: "btc", name: "Bitcoin", price: 48258, marketCap: 960000000000, rank: 1, volume24h: 1000000, change24h: 2.2 } ] } as any);
    fits(out, listMarketsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/coins/markets");
    expect(Object.fromEntries(req.query)).toEqual({ vs_currency: "usd", order: "market_cap_desc", per_page: "1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getPrices, { coins: [ "bitcoin" ], currencies: [ "brl" ] }, getPricesContract, "/simple/price"],
  [listMarkets, { currency: "usd", limit: 1 }, listMarketsContract, "/coins/markets"],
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
});
