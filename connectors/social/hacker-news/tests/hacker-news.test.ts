// The hacker-news nodes against the fake Hacker News: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchStories from "../nodes/v1/hacker-news/search-stories/search-stories";
import searchStoriesContract from "../nodes/v1/hacker-news/search-stories/search-stories.contract.json";
import frontPage from "../nodes/v1/hacker-news/front-page/front-page";
import frontPageContract from "../nodes/v1/hacker-news/front-page/front-page.contract.json";
import getComments from "../nodes/v1/hacker-news/get-comments/get-comments";
import getCommentsContract from "../nodes/v1/hacker-news/get-comments/get-comments.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "hacker-news": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("hacker-news/search-stories@1", () => {
  const input = { query: "dropbox", minPoints: 100 };

  test("GET /search: what it sends and what it answers", async () => {
    const out = await searchStories(input as any, ctx());
    expect(out).toEqual({ stories: [ { id: "8863", title: "My YC app", url: "https://example.com", text: null, author: "dhouston", points: 104, comments: 71, createdAt: 1175714200 } ], pages: 1 } as any);
    fits(out, searchStoriesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/search");
    expect(Object.fromEntries(req.query)).toEqual({ query: "dropbox", tags: "story", numericFilters: "points>=100", hitsPerPage: "20" });
  });

  test("newest: another path", async () => {
    await searchStories({ query: "", newest: true, since: 1 }, ctx()).catch(() => {});
    expect(fake.requests[0]!.path).toBe("/search_by_date");
    expect(fake.requests[0]!.query.get("numericFilters")).toBe("created_at_i>1");
  });
});

describe("hacker-news/front-page@1", () => {
  const input = {};

  test("GET /search: what it sends and what it answers", async () => {
    const out = await frontPage(input as any, ctx());
    expect(out).toEqual({ stories: [ { id: "8863", title: "My YC app", url: "https://example.com", text: null, author: "dhouston", points: 104, comments: 71, createdAt: 1175714200 } ] } as any);
    fits(out, frontPageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/search");
    expect(Object.fromEntries(req.query)).toEqual({ tags: "front_page", hitsPerPage: "30" });
  });
});

describe("hacker-news/get-comments@1", () => {
  const input = { storyId: "8863" };

  test("GET /items/8863: what it sends and what it answers", async () => {
    const out = await getComments(input as any, ctx());
    expect(out).toEqual({ title: "My YC app", comments: [ { id: "1", author: "ada", html: "<p>Nice", depth: 0, createdAt: 5 }, { id: "2", author: "bob", html: "Yes", depth: 1, createdAt: 6 } ] } as any);
    fits(out, getCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/items/8863");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchStories, { query: "dropbox", minPoints: 100 }, searchStoriesContract, "/search"],
  [frontPage, {}, frontPageContract, "/search"],
  [getComments, { storyId: "8863" }, getCommentsContract, "/items/8863"],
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
