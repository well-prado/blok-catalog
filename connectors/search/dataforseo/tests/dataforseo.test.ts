// The dataforseo nodes against the fake DataForSEO: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchGoogle from "../nodes/v1/dataforseo/search-google/search-google";
import searchGoogleContract from "../nodes/v1/dataforseo/search-google/search-google.contract.json";
import getSearchVolume from "../nodes/v1/dataforseo/get-search-volume/get-search-volume";
import getSearchVolumeContract from "../nodes/v1/dataforseo/get-search-volume/get-search-volume.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { login: "fake-dataforseo-login", password: "fake-dataforseo-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { dataforseo: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("dataforseo/search-google@1", () => {
  const input = { keyword: "c++ 50%", locationCode: 2076, languageCode: "pt" };

  test("POST /serp/google/organic/live/advanced: what it sends and what it answers", async () => {
    const out = await searchGoogle(input as any, ctx());
    expect(out).toEqual({ results: [ { position: 1, title: "Hi", url: "https://example.com/", domain: "example.com", snippet: "Text" } ], otherItems: [ { type: "people_also_ask" } ], costUsd: 0.002 } as any);
    fits(out, searchGoogleContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/serp/google/organic/live/advanced");
    expect(req.body).toEqual([ { keyword: "c%2B%2B 50%25", location_code: 2076, language_code: "pt" } ]);
  });

  const answers = (code: number, message = "said so") => fake.script({ path: "/serp/google/organic/live/advanced", body: { status_code: 20000, cost: 0, tasks: [{ status_code: code, status_message: message, result: null }] } });

  test("no results: an empty answer", async () => {
    answers(40102);
    expect(await searchGoogle(input, ctx())).toEqual({ results: [], otherItems: [], costUsd: 0 });
  });

  test.each([[40501, "invalid_input"], [40200, "quota_exceeded"], [40202, "rate_limited"], [50000, "upstream_unavailable"], [40104, "forbidden"], [40100, "unauthorized"]])("a 200 with %d inside: %s", async (code, want) => {
    answers(code);
    const e = await failure(searchGoogle(input, ctx()), searchGoogleContract, conn);
    expect(e.code).toBe(want);
    expect(e.message).toContain("said so");
  });
});

describe("dataforseo/get-search-volume@1", () => {
  const input = { keywords: [ "blok" ], locationCode: 2076 };

  test("POST /keywords_data/google_ads/search_volume/live: what it sends and what it answers", async () => {
    const out = await getSearchVolume(input as any, ctx());
    expect(out).toEqual({ keywords: [ { keyword: "blok", monthlySearches: 90, competition: "LOW", cpc: 0.5, months: [ { year: 2026, month: 11, searches: 110 } ] } ], costUsd: 0.075 } as any);
    fits(out, getSearchVolumeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/keywords_data/google_ads/search_volume/live");
    expect(req.body).toEqual([ { keywords: [ "blok" ], location_code: 2076 } ]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchGoogle, { keyword: "c++ 50%", locationCode: 2076, languageCode: "pt" }, searchGoogleContract, "/serp/google/organic/live/advanced"],
  [getSearchVolume, { keywords: [ "blok" ], locationCode: 2076 }, getSearchVolumeContract, "/keywords_data/google_ads/search_volume/live"],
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
    const e: any = await run(input, ctx({ connections: { dataforseo: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
