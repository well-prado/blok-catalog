// The nasa nodes against the fake NASA: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import pictureOfTheDay from "../nodes/v1/nasa/picture-of-the-day/picture-of-the-day";
import pictureOfTheDayContract from "../nodes/v1/nasa/picture-of-the-day/picture-of-the-day.contract.json";
import nearEarthObjects from "../nodes/v1/nasa/near-earth-objects/near-earth-objects";
import nearEarthObjectsContract from "../nodes/v1/nasa/near-earth-objects/near-earth-objects.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-nasa-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { nasa: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("nasa/picture-of-the-day@1", () => {
  const input = { date: "2026-01-01" };

  test("GET /planetary/apod: what it sends and what it answers", async () => {
    const out = await pictureOfTheDay(input as any, ctx());
    expect(out).toEqual({ date: "2026-01-01", title: "Moon", explanation: "The Moon.", mediaType: "image", url: "https://apod.nasa.gov/a.jpg", hdUrl: "https://apod.nasa.gov/b.jpg", copyright: null } as any);
    fits(out, pictureOfTheDayContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/planetary/apod");
    expect(Object.fromEntries(req.query)).toEqual({ date: "2026-01-01", api_key: "fake-nasa-apikey" });
  });
});

describe("nasa/near-earth-objects@1", () => {
  const input = { startDate: "2026-01-01", endDate: "2026-01-01" };

  test("GET /neo/rest/v1/feed: what it sends and what it answers", async () => {
    const out = await nearEarthObjects(input as any, ctx());
    expect(out).toEqual({ objects: [ { id: "2418265", name: "418265", date: "2026-01-01", hazardous: false, minDiameterMeters: 1338.5, maxDiameterMeters: 2992.5, speedKmh: 51739.5, missDistanceKm: 26894001.5 } ] } as any);
    fits(out, nearEarthObjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/neo/rest/v1/feed");
    expect(Object.fromEntries(req.query)).toEqual({ start_date: "2026-01-01", end_date: "2026-01-01", api_key: "fake-nasa-apikey" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [pictureOfTheDay, { date: "2026-01-01" }, pictureOfTheDayContract, "/planetary/apod"],
  [nearEarthObjects, { startDate: "2026-01-01", endDate: "2026-01-01" }, nearEarthObjectsContract, "/neo/rest/v1/feed"],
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
    const e: any = await run(input, ctx({ connections: { nasa: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
