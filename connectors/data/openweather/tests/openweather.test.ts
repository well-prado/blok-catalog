// The openweather nodes against the fake OpenWeather: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import current from "../nodes/v1/openweather/current/current";
import currentContract from "../nodes/v1/openweather/current/current.contract.json";
import forecast from "../nodes/v1/openweather/forecast/forecast";
import forecastContract from "../nodes/v1/openweather/forecast/forecast.contract.json";
import findCity from "../nodes/v1/openweather/find-city/find-city";
import findCityContract from "../nodes/v1/openweather/find-city/find-city.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-openweather-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { openweather: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("openweather/current@1", () => {
  const input = { lat: -23.55, lon: -46.63, lang: "pt_br" };

  test("GET /data/2.5/weather: what it sends and what it answers", async () => {
    const out = await current(input as any, ctx());
    expect(out).toEqual({ condition: "Rain", description: "chuva leve", temperature: 24.5, feelsLike: 25, humidity: 70, windSpeed: 3.1, observedAt: 1767225600 } as any);
    fits(out, currentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/data/2.5/weather");
    expect(Object.fromEntries(req.query)).toEqual({ lat: "-23.55", lon: "-46.63", units: "metric", lang: "pt_br", appid: "fake-openweather-apikey" });
  });
});

describe("openweather/forecast@1", () => {
  const input = { lat: -23.55, lon: -46.63, lang: "pt_br" };

  test("GET /data/2.5/forecast: what it sends and what it answers", async () => {
    const out = await forecast(input as any, ctx());
    expect(out).toEqual({ city: "São Paulo", entries: [ { at: 1767225600, condition: "Rain", description: "chuva leve", temperature: 24.5, rainChance: 0.8, rainMm: 1.2 } ] } as any);
    fits(out, forecastContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/data/2.5/forecast");
    expect(Object.fromEntries(req.query)).toEqual({ lat: "-23.55", lon: "-46.63", units: "metric", lang: "pt_br", appid: "fake-openweather-apikey" });
  });
});

describe("openweather/find-city@1", () => {
  const input = { name: "São Paulo,BR" };

  test("GET /geo/1.0/direct: what it sends and what it answers", async () => {
    const out = await findCity(input as any, ctx());
    expect(out).toEqual({ places: [ { name: "São Paulo", state: "São Paulo", country: "BR", lat: -23.55, lon: -46.63 } ] } as any);
    fits(out, findCityContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/geo/1.0/direct");
    expect(Object.fromEntries(req.query)).toEqual({ q: "São Paulo,BR", limit: "5", appid: "fake-openweather-apikey" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [current, { lat: -23.55, lon: -46.63, lang: "pt_br" }, currentContract, "/data/2.5/weather"],
  [forecast, { lat: -23.55, lon: -46.63, lang: "pt_br" }, forecastContract, "/data/2.5/forecast"],
  [findCity, { name: "São Paulo,BR" }, findCityContract, "/geo/1.0/direct"],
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
    const e: any = await run(input, ctx({ connections: { openweather: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
