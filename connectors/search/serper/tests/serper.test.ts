// The serper nodes against the fake Serper: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import search from "../nodes/v1/serper/search/search";
import searchContract from "../nodes/v1/serper/search/search.contract.json";
import searchNews from "../nodes/v1/serper/search-news/search-news";
import searchNewsContract from "../nodes/v1/serper/search-news/search-news.contract.json";
import searchPlaces from "../nodes/v1/serper/search-places/search-places";
import searchPlacesContract from "../nodes/v1/serper/search-places/search-places.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-serper-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { serper: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("serper/search@1", () => {
  const input = { query: "blok", country: "br", since: "month" };

  test("POST /search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://example.com", snippet: "Text", position: 1, date: null } ], answer: "It is.", questions: [ { question: "Why?", answer: "So.", url: "https://example.com" } ], related: [ "blok 3" ] } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/search");
    expect(req.body).toEqual({ q: "blok", gl: "br", tbs: "qdr:m" });
  });

  test("a wrong key comes as 403, a spent account as 400", async () => {
    fake.script({ path: "/search", status: 403, body: { message: "Unauthorized.", statusCode: 403 } });
    expect((await failure(search(input as any, ctx()), searchContract, conn)).code).toBe("unauthorized");
    fake.script({ path: "/search", status: 400, body: { message: "Not enough credits", statusCode: 400 } });
    expect((await failure(search(input as any, ctx()), searchContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("serper/search-news@1", () => {
  const input = { query: "blok" };

  test("POST /news: what it sends and what it answers", async () => {
    const out = await searchNews(input as any, ctx());
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://bbc.co.uk/1", snippet: "Text", source: "BBC", date: "2 hours ago", imageUrl: null } ] } as any);
    fits(out, searchNewsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/news");
    expect(req.body).toEqual({ q: "blok" });
  });
});

describe("serper/search-places@1", () => {
  const input = { query: "padaria em Campinas", country: "br" };

  test("POST /places: what it sends and what it answers", async () => {
    const out = await searchPlaces(input as any, ctx());
    expect(out).toEqual({ places: [ { name: "Pão", address: "Rua A, 1", phone: "+55 19 3333", website: "https://pao", category: "Bakery", rating: 4.7, ratings: 120, latitude: -22.9, longitude: -47.1, placeKey: "123" } ] } as any);
    fits(out, searchPlacesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/places");
    expect(req.body).toEqual({ q: "padaria em Campinas", gl: "br" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [search, { query: "blok", country: "br", since: "month" }, searchContract, "/search"],
  [searchNews, { query: "blok" }, searchNewsContract, "/news"],
  [searchPlaces, { query: "padaria em Campinas", country: "br" }, searchPlacesContract, "/places"],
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
    const e: any = await run(input, ctx({ connections: { serper: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
