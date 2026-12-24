// The newsapi nodes against the fake NewsAPI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchArticles from "../nodes/v1/newsapi/search-articles/search-articles";
import searchArticlesContract from "../nodes/v1/newsapi/search-articles/search-articles.contract.json";
import listHeadlines from "../nodes/v1/newsapi/list-headlines/list-headlines";
import listHeadlinesContract from "../nodes/v1/newsapi/list-headlines/list-headlines.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-newsapi-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { newsapi: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("newsapi/search-articles@1", () => {
  const input = { query: "blok", language: "pt", domains: [ "bbc.co.uk", "g1.globo.com" ] };

  test("GET /everything: what it sends and what it answers", async () => {
    const out = await searchArticles(input as any, ctx());
    expect(out).toEqual({ total: 1, articles: [ { title: "Hi", url: "https://bbc.co.uk/1", source: "BBC", author: null, description: "Text", content: "Text", imageUrl: null, publishedAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, searchArticlesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/everything");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", domains: "bbc.co.uk,g1.globo.com", language: "pt", pageSize: "20" });
  });

  test("a spent key: quota_exceeded", async () => {
    fake.script({ path: "/everything", status: 429, times: 2, body: { status: "error", code: "apiKeyExhausted", message: "no more" } });
    expect((await failure(searchArticles(input, ctx()), searchArticlesContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("newsapi/list-headlines@1", () => {
  const input = { country: "us", category: "technology" };

  test("GET /top-headlines: what it sends and what it answers", async () => {
    const out = await listHeadlines(input as any, ctx());
    expect(out).toEqual({ total: 1, articles: [ { title: "Hi", url: "https://bbc.co.uk/1", source: "BBC", author: null, description: "Text", content: "Text", imageUrl: null, publishedAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, listHeadlinesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/top-headlines");
    expect(Object.fromEntries(req.query)).toEqual({ country: "us", category: "technology", pageSize: "20" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchArticles, { query: "blok", language: "pt", domains: [ "bbc.co.uk", "g1.globo.com" ] }, searchArticlesContract, "/everything"],
  [listHeadlines, { country: "us", category: "technology" }, listHeadlinesContract, "/top-headlines"],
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
    const e: any = await run(input, ctx({ connections: { newsapi: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
