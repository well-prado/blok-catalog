// The open-meteo nodes against the fake Open-Meteo: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchPlace from "../nodes/v1/open-meteo/search-place/search-place";
import searchPlaceContract from "../nodes/v1/open-meteo/search-place/search-place.contract.json";
import getForecast from "../nodes/v1/open-meteo/get-forecast/get-forecast";
import getForecastContract from "../nodes/v1/open-meteo/get-forecast/get-forecast.contract.json";
import getHistory from "../nodes/v1/open-meteo/get-history/get-history";
import getHistoryContract from "../nodes/v1/open-meteo/get-history/get-history.contract.json";
import getAirQuality from "../nodes/v1/open-meteo/get-air-quality/get-air-quality";
import getAirQualityContract from "../nodes/v1/open-meteo/get-air-quality/get-air-quality.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "open-meteo": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("open-meteo/search-place@1", () => {
  const input = { name: "Campinas", country: "BR", language: "pt", limit: 1 };

  test("GET /v1/search: what it sends and what it answers", async () => {
    const out = await searchPlace(input as any, ctx());
    expect(out).toEqual({ places: [ { id: 3467865, name: "Campinas", lat: -22.90556, lng: -47.06083, country: "BR", region: "São Paulo", timezone: "America/Sao_Paulo", population: 1031554 } ] } as any);
    fits(out, searchPlaceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/search");
    expect(Object.fromEntries(req.query)).toEqual({ name: "Campinas", countryCode: "BR", language: "pt", count: "1" });
  });

  test("nothing found: an empty list", async () => {
    fake.script({ path: "/v1/search", body: { generationtime_ms: 0.1 } });
    expect(await searchPlace(input, ctx())).toEqual({ places: [] });
  });

  test("each path has its host, and a paying customer their own", async () => {
    const seen: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => (seen.push(url), Response.json({ results: [], timezone: "GMT" }))) as any;
    try {
      await searchPlace({ name: "Campinas" }, ctx({ connections: {} }));
      await getHistory({ lat: 1, lng: 2, from: "2026-01-01", to: "2026-01-02" }, ctx({ connections: { "open-meteo": { apiKey: "k" } } }));
    } finally {
      globalThis.fetch = real;
    }
    expect(seen[0]).toBe("https://geocoding-api.open-meteo.com/v1/search?name=Campinas");
    expect(seen[1]).toStartWith("https://customer-archive-api.open-meteo.com/v1/archive?");
    expect(seen[1]).toContain("apikey=k");
  });
});

describe("open-meteo/get-forecast@1", () => {
  const input = { lat: -22.9, lng: -47.06, current: [ "temperature_2m" ], hourly: [ "temperature_2m" ], daily: [ "precipitation_sum" ], days: 1 };

  test("GET /v1/forecast: what it sends and what it answers", async () => {
    const out = await getForecast(input as any, ctx());
    expect(out).toEqual({ timezone: "America/Sao_Paulo", hourly: [ { time: "2026-02-02T00:00", temperature_2m: 20.5 }, { time: "2026-02-02T01:00", temperature_2m: null } ], daily: [ { time: "2026-02-02", precipitation_sum: 3.2 } ], units: { temperature_2m: "°C", precipitation_sum: "mm" }, current: { time: "2026-02-02T10:00", interval: 900, temperature_2m: 27.1 } } as any);
    fits(out, getForecastContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/forecast");
    expect(Object.fromEntries(req.query)).toEqual({ latitude: "-22.9", longitude: "-47.06", current: "temperature_2m", hourly: "temperature_2m", daily: "precipitation_sum", forecast_days: "1", timezone: "auto" });
  });

  test("a used up day is quota_exceeded, too many in a minute rate_limited", async () => {
    for (const [reason, want] of [["Daily API request limit exceeded. Please try again tomorrow.", "quota_exceeded"], ["Minutely API request limit exceeded. Please try again in one minute.", "rate_limited"]] as const) {
      fake.script({ path: "/v1/forecast", status: 429, body: { error: true, reason } });
      expect((await failure(getForecast(input, ctx()), getForecastContract, conn)).code).toBe(want);
    }
  });
});

describe("open-meteo/get-history@1", () => {
  const input = { lat: -22.9, lng: -47.06, from: "2026-02-02", to: "2026-02-02", hourly: [ "temperature_2m" ], daily: [ "precipitation_sum" ] };

  test("GET /v1/archive: what it sends and what it answers", async () => {
    const out = await getHistory(input as any, ctx());
    expect(out).toEqual({ timezone: "America/Sao_Paulo", hourly: [ { time: "2026-02-02T00:00", temperature_2m: 20.5 }, { time: "2026-02-02T01:00", temperature_2m: null } ], daily: [ { time: "2026-02-02", precipitation_sum: 3.2 } ], units: { temperature_2m: "°C", precipitation_sum: "mm" } } as any);
    fits(out, getHistoryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/archive");
    expect(Object.fromEntries(req.query)).toEqual({ latitude: "-22.9", longitude: "-47.06", start_date: "2026-02-02", end_date: "2026-02-02", hourly: "temperature_2m", daily: "precipitation_sum", timezone: "auto" });
  });
});

describe("open-meteo/get-air-quality@1", () => {
  const input = { lat: -22.9, lng: -47.06, current: [ "us_aqi" ] };

  test("GET /v1/air-quality: what it sends and what it answers", async () => {
    const out = await getAirQuality(input as any, ctx());
    expect(out).toEqual({ timezone: "GMT", current: { time: "2026-02-02T10:00", interval: 3600, us_aqi: 130 }, hourly: [], units: { us_aqi: "USAQI" } } as any);
    fits(out, getAirQualityContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/air-quality");
    expect(Object.fromEntries(req.query)).toEqual({ latitude: "-22.9", longitude: "-47.06", current: "us_aqi", timezone: "auto" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchPlace, { name: "Campinas", country: "BR", language: "pt", limit: 1 }, searchPlaceContract, "/v1/search"],
  [getForecast, { lat: -22.9, lng: -47.06, current: [ "temperature_2m" ], hourly: [ "temperature_2m" ], daily: [ "precipitation_sum" ], days: 1 }, getForecastContract, "/v1/forecast"],
  [getHistory, { lat: -22.9, lng: -47.06, from: "2026-02-02", to: "2026-02-02", hourly: [ "temperature_2m" ], daily: [ "precipitation_sum" ] }, getHistoryContract, "/v1/archive"],
  [getAirQuality, { lat: -22.9, lng: -47.06, current: [ "us_aqi" ] }, getAirQualityContract, "/v1/air-quality"],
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
