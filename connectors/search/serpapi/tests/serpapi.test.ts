// The serpapi nodes against the fake SerpApi: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchWeb from "../nodes/v1/serpapi/search-web/search-web";
import searchWebContract from "../nodes/v1/serpapi/search-web/search-web.contract.json";
import search from "../nodes/v1/serpapi/search/search";
import searchContract from "../nodes/v1/serpapi/search/search.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-serpapi-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { serpapi: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("serpapi/search-web@1", () => {
  const input = { query: "coffee", country: "br" };

  test("GET /search.json: what it sends and what it answers", async () => {
    const out = await searchWeb(input as any, ctx());
    expect(out).toEqual({ results: [ { position: 1, title: "Coffee", url: "https://example.com", snippet: "A drink", source: "Example" } ], answer: null, questions: [ "Is coffee good?" ] } as any);
    fits(out, searchWebContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/search.json");
    expect(Object.fromEntries(req.query)).toEqual({ engine: "google", q: "coffee", gl: "br", api_key: "fake-serpapi-apikey" });
  });

  test("no searches left: quota_exceeded", async () => {
    fake.script({ path: "/search.json", status: 429, body: refusal(429, "Your account has run out of searches."), times: 2 });
    expect((await failure(searchWeb(input, ctx()), searchWebContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("serpapi/search@1", () => {
  const input = { engine: "google_news", params: { q: "blok" } };

  test("GET /search.json: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ data: { search_metadata: { status: "Success" }, organic_results: [ { position: 1, title: "Coffee", link: "https://example.com", snippet: "A drink", source: "Example" } ], related_questions: [ { question: "Is coffee good?" } ] } } as any);
    fits(out, searchContract.output);
    const req = fake.requests[0]!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/search.json");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", engine: "google_news", api_key: "fake-serpapi-apikey" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchWeb, { query: "coffee", country: "br" }, searchWebContract, "/search.json"],
  [search, { engine: "google_news", params: { q: "blok" } }, searchContract, "/search.json"],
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
    const e: any = await run(input, ctx({ connections: { serpapi: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
