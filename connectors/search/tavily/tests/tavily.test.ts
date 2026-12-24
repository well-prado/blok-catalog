// The tavily nodes against the fake Tavily: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import search from "../nodes/v1/tavily/search/search";
import searchContract from "../nodes/v1/tavily/search/search.contract.json";
import extractPages from "../nodes/v1/tavily/extract-pages/extract-pages";
import extractPagesContract from "../nodes/v1/tavily/extract-pages/extract-pages.contract.json";
import crawlSite from "../nodes/v1/tavily/crawl-site/crawl-site";
import crawlSiteContract from "../nodes/v1/tavily/crawl-site/crawl-site.contract.json";
import mapSite from "../nodes/v1/tavily/map-site/map-site";
import mapSiteContract from "../nodes/v1/tavily/map-site/map-site.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-tavily-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { tavily: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("tavily/search@1", () => {
  const input = { query: "blok framework", limit: 5, answer: true, topic: "news" };

  test("POST /search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ answer: "It is.", results: [ { title: "Hi", url: "https://example.com", content: "Text", score: 0.9, publishedAt: null } ] } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/search");
    expect(req.body).toEqual({ query: "blok framework", max_results: 5, topic: "news", include_answer: true });
  });
});

describe("tavily/extract-pages@1", () => {
  const input = { urls: [ "https://example.com", "https://nope" ] };

  test("POST /extract: what it sends and what it answers", async () => {
    const out = await extractPages(input as any, ctx());
    expect(out).toEqual({ pages: [ { url: "https://example.com", markdown: "# Hi" } ], failed: [ { url: "https://nope", error: "Failed to retrieve content" } ] } as any);
    fits(out, extractPagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/extract");
    expect(req.body).toEqual({ urls: [ "https://example.com", "https://nope" ], format: "markdown" });
  });
});

describe("tavily/crawl-site@1", () => {
  const input = { url: "https://example.com", limit: 10 };

  test("POST /crawl: what it sends and what it answers", async () => {
    const out = await crawlSite(input as any, ctx());
    expect(out).toEqual({ pages: [ { url: "https://example.com/a", markdown: "# A" } ] } as any);
    fits(out, crawlSiteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crawl");
    expect(req.body).toEqual({ url: "https://example.com", limit: 10, allow_external: false, format: "markdown" });
  });
});

describe("tavily/map-site@1", () => {
  const input = { url: "https://example.com" };

  test("POST /map: what it sends and what it answers", async () => {
    const out = await mapSite(input as any, ctx());
    expect(out).toEqual({ urls: [ "https://example.com/a" ] } as any);
    fits(out, mapSiteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/map");
    expect(req.body).toEqual({ url: "https://example.com", allow_external: false });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [search, { query: "blok framework", limit: 5, answer: true, topic: "news" }, searchContract, "/search"],
  [extractPages, { urls: [ "https://example.com", "https://nope" ] }, extractPagesContract, "/extract"],
  [crawlSite, { url: "https://example.com", limit: 10 }, crawlSiteContract, "/crawl"],
  [mapSite, { url: "https://example.com" }, mapSiteContract, "/map"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [432, "quota_exceeded"],
    [433, "quota_exceeded"],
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
    const e: any = await run(input, ctx({ connections: { tavily: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
