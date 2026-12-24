// The brave-search nodes against the fake Brave Search: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchWeb from "../nodes/v1/brave-search/search-web/search-web";
import searchWebContract from "../nodes/v1/brave-search/search-web/search-web.contract.json";
import searchNews from "../nodes/v1/brave-search/search-news/search-news";
import searchNewsContract from "../nodes/v1/brave-search/search-news/search-news.contract.json";
import getContext from "../nodes/v1/brave-search/get-context/get-context";
import getContextContract from "../nodes/v1/brave-search/get-context/get-context.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-brave-search-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "brave-search": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("brave-search/search-web@1", () => {
  const input = { query: "blok", limit: 5, since: "week", country: "BR" };

  test("GET /web/search: what it sends and what it answers", async () => {
    const out = await searchWeb(input as any, ctx());
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://example.com", snippet: "Text", age: "2 days ago" } ], more: true } as any);
    fits(out, searchWebContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/web/search");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", count: "5", country: "BR", freshness: "pw", result_filter: "web", text_decorations: "false" });
  });

  test("Brave's own code decides: a wrong token comes as 422, a spent plan as 402 or 429", async () => {
    const code = async (status: number, code: string) => {
      fake.script({ path: "/web/search", status, body: { type: "ErrorResponse", error: { status, code, detail: "no" } } });
      return (await failure(searchWeb(input as any, ctx()), searchWebContract, conn)).code;
    };
    expect(await code(422, "SUBSCRIPTION_TOKEN_INVALID")).toBe("unauthorized");
    expect(await code(429, "QUOTA_LIMITED")).toBe("quota_exceeded");
    expect(await code(429, "RATE_LIMITED")).toBe("rate_limited");
  });
});

describe("brave-search/search-news@1", () => {
  const input = { query: "blok", limit: 5 };

  test("GET /news/search: what it sends and what it answers", async () => {
    const out = await searchNews(input as any, ctx());
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://bbc.co.uk/1", snippet: "Text", source: "bbc.co.uk", age: "1 hour ago", imageUrl: "https://i" } ] } as any);
    fits(out, searchNewsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/news/search");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", count: "5" });
  });
});

describe("brave-search/get-context@1", () => {
  const input = { query: "blok", maxTokens: 2048 };

  test("GET /llm/context: what it sends and what it answers", async () => {
    const out = await getContext(input as any, ctx());
    expect(out).toEqual({ pages: [ { url: "https://example.com", title: "Hi", passages: [ "Text" ] } ] } as any);
    fits(out, getContextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/llm/context");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", maximum_number_of_tokens: "2048" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchWeb, { query: "blok", limit: 5, since: "week", country: "BR" }, searchWebContract, "/web/search"],
  [searchNews, { query: "blok", limit: 5 }, searchNewsContract, "/news/search"],
  [getContext, { query: "blok", maxTokens: 2048 }, getContextContract, "/llm/context"],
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
    const e: any = await run(input, ctx({ connections: { "brave-search": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
