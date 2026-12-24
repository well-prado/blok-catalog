// The reddit nodes against the fake Reddit: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listPosts from "../nodes/v1/reddit/list-posts/list-posts";
import listPostsContract from "../nodes/v1/reddit/list-posts/list-posts.contract.json";
import searchPosts from "../nodes/v1/reddit/search-posts/search-posts";
import searchPostsContract from "../nodes/v1/reddit/search-posts/search-posts.contract.json";
import getComments from "../nodes/v1/reddit/get-comments/get-comments";
import getCommentsContract from "../nodes/v1/reddit/get-comments/get-comments.contract.json";
import submitPost from "../nodes/v1/reddit/submit-post/submit-post";
import submitPostContract from "../nodes/v1/reddit/submit-post/submit-post.contract.json";
import comment from "../nodes/v1/reddit/comment/comment";
import commentContract from "../nodes/v1/reddit/comment/comment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-reddit-accesstoken", userAgent: "fake-reddit-useragent" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { reddit: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("reddit/list-posts@1", () => {
  const input = { subreddit: "test", sort: "top", period: "week" };

  test("GET /r/test/top: what it sends and what it answers", async () => {
    const out = await listPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { id: "t3_1", title: "Hello", text: "First", url: "https://www.reddit.com/r/test/comments/1/hello/", permalink: "https://www.reddit.com/r/test/comments/1/hello/", subreddit: "test", author: "ada", score: 5, comments: 1, nsfw: false, createdAt: 1767225600 } ], after: "t3_1" } as any);
    fits(out, listPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/r/test/top");
    expect(Object.fromEntries(req.query)).toEqual({ t: "week", limit: "25", raw_json: "1" });
  });
});

describe("reddit/search-posts@1", () => {
  const input = { query: "blok", subreddit: "test" };

  test("GET /r/test/search: what it sends and what it answers", async () => {
    const out = await searchPosts(input as any, ctx());
    expect(out).toEqual({ posts: [], after: null } as any);
    fits(out, searchPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/r/test/search");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", restrict_sr: "true", type: "link", limit: "25", raw_json: "1" });
  });

  test("without a subreddit it searches all of Reddit", async () => {
    expect((await searchPosts({ query: "blok" }, ctx())).posts).toHaveLength(1);
    expect(fake.requests[0]!.path).toBe("/search");
  });
});

describe("reddit/get-comments@1", () => {
  const input = { postId: "t3_1", sort: "top" };

  test("GET /comments/1: what it sends and what it answers", async () => {
    const out = await getComments(input as any, ctx());
    expect(out).toEqual({ comments: [ { id: "t1_1", parentId: "t3_1", author: "bob", text: "Hi", score: 2, depth: 0, createdAt: 1767225601 }, { id: "t1_2", parentId: "t1_1", author: "ada", text: "Hey", score: 1, depth: 1, createdAt: 1767225602 } ], more: 7 } as any);
    fits(out, getCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/comments/1");
    expect(Object.fromEntries(req.query)).toEqual({ sort: "top", raw_json: "1" });
  });
});

describe("reddit/submit-post@1", () => {
  const input = { subreddit: "test", title: "Hello", text: "First" };

  test("POST /api/submit: what it sends and what it answers", async () => {
    const out = await submitPost(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "t3_1", url: "https://www.reddit.com/r/test/comments/1/hello/" } as any);
    fits(out, submitPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/submit");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ api_type: "json", sr: "test", title: "Hello", kind: "self", text: "First" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await submitPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, submitPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([
    ["RATELIMIT", "rate_limited"],
    ["SUBREDDIT_NOEXIST", "not_found"],
    ["SUBREDDIT_NOTALLOWED", "forbidden"],
    ["ALREADY_SUB", "conflict"],
    ["NO_TEXT", "invalid_input"],
  ])("HTTP 200 with %s: %s", async (code, want) => {
    fake.script({ path: "/api/submit", body: { json: { errors: [[code, "Reddit says no", "sr"]] } } });
    const e = await failure(submitPost(input, ctx()), submitPostContract, conn);
    expect([e.code, e.message]).toEqual([want, "Reddit says no"]);
  });
});

describe("reddit/comment@1", () => {
  const input = { parentId: "t3_1", text: "Thanks" };

  test("POST /api/comment: what it sends and what it answers", async () => {
    const out = await comment(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "t1_9" } as any);
    fits(out, commentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/comment");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ api_type: "json", thing_id: "t3_1", text: "Thanks" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await comment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, commentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listPosts, { subreddit: "test", sort: "top", period: "week" }, listPostsContract, "/r/test/top"],
  [searchPosts, { query: "blok", subreddit: "test" }, searchPostsContract, "/r/test/search"],
  [getComments, { postId: "t3_1", sort: "top" }, getCommentsContract, "/comments/1"],
  [submitPost, { subreddit: "test", title: "Hello", text: "First" }, submitPostContract, "/api/submit"],
  [comment, { parentId: "t3_1", text: "Thanks" }, commentContract, "/api/comment"],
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
    const e: any = await run(input, ctx({ connections: { reddit: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
