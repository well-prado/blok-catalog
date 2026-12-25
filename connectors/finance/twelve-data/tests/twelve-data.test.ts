// The twelve-data nodes against the fake Twelve Data: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getQuote from "../nodes/v1/twelve-data/get-quote/get-quote";
import getQuoteContract from "../nodes/v1/twelve-data/get-quote/get-quote.contract.json";
import getPrices from "../nodes/v1/twelve-data/get-prices/get-prices";
import getPricesContract from "../nodes/v1/twelve-data/get-prices/get-prices.contract.json";
import convertCurrency from "../nodes/v1/twelve-data/convert-currency/convert-currency";
import convertCurrencyContract from "../nodes/v1/twelve-data/convert-currency/convert-currency.contract.json";
import searchSymbol from "../nodes/v1/twelve-data/search-symbol/search-symbol";
import searchSymbolContract from "../nodes/v1/twelve-data/search-symbol/search-symbol.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-twelve-data-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "twelve-data": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("twelve-data/get-quote@1", () => {
  const input = { symbol: "AAPL" };

  test("GET /quote: what it sends and what it answers", async () => {
    const out = await getQuote(input as any, ctx());
    expect(out).toEqual({ symbol: "AAPL", name: "Apple", exchange: "NASDAQ", currency: "USD", price: 345.67, open: 343.57, high: 345.83, low: 342.6, volume: 12929927, previousClose: 342.43, changePercent: 0.946, marketOpen: false, at: "2026-02-02T02:40:00.000Z" } as any);
    fits(out, getQuoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/quote");
    expect(Object.fromEntries(req.query)).toEqual({ symbol: "AAPL" });
  });

  test("a refusal inside a 200, and a used up day", async () => {
    fake.script({ path: "/quote", status: 200, body: { code: 404, message: "symbol not found", status: "error" } }, { path: "/quote", status: 429, body: { code: 429, message: "You have run out of API credits for the day.", status: "error" } });
    expect((await failure(getQuote(input, ctx()), getQuoteContract, conn)).code).toBe("not_found");
    expect((await failure(getQuote(input, ctx()), getQuoteContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("twelve-data/get-prices@1", () => {
  const input = { symbol: "AAPL", interval: "1day", count: 1 };

  test("GET /time_series: what it sends and what it answers", async () => {
    const out = await getPrices(input as any, ctx());
    expect(out).toEqual({ symbol: "AAPL", currency: "USD", prices: [ { at: "2026-12-24", open: 343.57, high: 345.83, low: 342.6, close: 345.67, volume: 12929927 } ] } as any);
    fits(out, getPricesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/time_series");
    expect(Object.fromEntries(req.query)).toEqual({ symbol: "AAPL", interval: "1day", outputsize: "1" });
  });

  test("a pair's prices are in its second currency", async () => {
    fake.script({ path: "/time_series", body: { meta: { symbol: "USD/BRL", currency_quote: "Brazilian Real" }, values: [], status: "ok" } });
    expect(await getPrices({ symbol: "USD/BRL", interval: "1h" }, ctx())).toEqual({ symbol: "USD/BRL", currency: "BRL", prices: [] });
  });
});

describe("twelve-data/convert-currency@1", () => {
  const input = { from: "USD", to: "BRL", amount: 2 };

  test("GET /exchange_rate: what it sends and what it answers", async () => {
    const out = await convertCurrency(input as any, ctx());
    expect(out).toEqual({ rate: 5.5, amount: 11, at: "2026-02-02T02:40:00.000Z" } as any);
    fits(out, convertCurrencyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/exchange_rate");
    expect(Object.fromEntries(req.query)).toEqual({ symbol: "USD/BRL" });
  });
});

describe("twelve-data/search-symbol@1", () => {
  const input = { text: "Petrobras", limit: 1 };

  test("GET /symbol_search: what it sends and what it answers", async () => {
    const out = await searchSymbol(input as any, ctx());
    expect(out).toEqual({ symbols: [ { symbol: "PETR4", name: "Petrobras PN", exchange: "Bovespa", type: "Common Stock", country: "Brazil", currency: "BRL" } ] } as any);
    fits(out, searchSymbolContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/symbol_search");
    expect(Object.fromEntries(req.query)).toEqual({ symbol: "Petrobras", outputsize: "1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getQuote, { symbol: "AAPL" }, getQuoteContract, "/quote"],
  [getPrices, { symbol: "AAPL", interval: "1day", count: 1 }, getPricesContract, "/time_series"],
  [convertCurrency, { from: "USD", to: "BRL", amount: 2 }, convertCurrencyContract, "/exchange_rate"],
  [searchSymbol, { text: "Petrobras", limit: 1 }, searchSymbolContract, "/symbol_search"],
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
    const e: any = await run(input, ctx({ connections: { "twelve-data": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
