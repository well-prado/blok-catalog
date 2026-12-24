// The raindrop nodes against the fake Raindrop.io: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import saveBookmark from "../nodes/v1/raindrop/save-bookmark/save-bookmark";
import saveBookmarkContract from "../nodes/v1/raindrop/save-bookmark/save-bookmark.contract.json";
import searchBookmarks from "../nodes/v1/raindrop/search-bookmarks/search-bookmarks";
import searchBookmarksContract from "../nodes/v1/raindrop/search-bookmarks/search-bookmarks.contract.json";
import listCollections from "../nodes/v1/raindrop/list-collections/list-collections";
import listCollectionsContract from "../nodes/v1/raindrop/list-collections/list-collections.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-raindrop-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { raindrop: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("raindrop/save-bookmark@1", () => {
  const input = { url: "https://example.com", tags: [ "docs" ], collectionId: 3 };

  test("POST /raindrop: what it sends and what it answers", async () => {
    const out = await saveBookmark(input as any, ctx());
    expect(out).toEqual({ status: "created", bookmark: { id: "7", url: "https://example.com", title: "Example", excerpt: "", note: "", tags: [ "docs" ], type: "link", collectionId: "3", createdAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, saveBookmarkContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/raindrop");
    expect(req.body).toEqual({ link: "https://example.com", tags: [ "docs" ], collection: { $id: 3 }, pleaseParse: {} });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await saveBookmark(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, saveBookmarkContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("raindrop/search-bookmarks@1", () => {
  const input = { search: "#docs" };

  test("GET /raindrops/0: what it sends and what it answers", async () => {
    const out = await searchBookmarks(input as any, ctx());
    expect(out).toEqual({ bookmarks: [ { id: "7", url: "https://example.com", title: "Example", excerpt: "", note: "", tags: [ "docs" ], type: "link", collectionId: "3", createdAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, searchBookmarksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/raindrops/0");
    expect(Object.fromEntries(req.query)).toEqual({ search: "#docs", perpage: "25" });
  });
});

describe("raindrop/list-collections@1", () => {
  const input = {};

  test("GET /collections: what it sends and what it answers", async () => {
    const out = await listCollections(input as any, ctx());
    expect(out).toEqual({ collections: [ { id: "3", title: "Docs", count: 4 } ] } as any);
    fits(out, listCollectionsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/collections");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [saveBookmark, { url: "https://example.com", tags: [ "docs" ], collectionId: 3 }, saveBookmarkContract, "/raindrop"],
  [searchBookmarks, { search: "#docs" }, searchBookmarksContract, "/raindrops/0"],
  [listCollections, {}, listCollectionsContract, "/collections"],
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
    const e: any = await run(input, ctx({ connections: { raindrop: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
