// The x nodes against the fake X: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPost from "../nodes/v1/x/create-post/create-post";
import createPostContract from "../nodes/v1/x/create-post/create-post.contract.json";
import deletePost from "../nodes/v1/x/delete-post/delete-post";
import deletePostContract from "../nodes/v1/x/delete-post/delete-post.contract.json";
import searchPosts from "../nodes/v1/x/search-posts/search-posts";
import searchPostsContract from "../nodes/v1/x/search-posts/search-posts.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-x-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { x: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("x/create-post@1", () => {
  const input = { text: "BLOK 3 is out", replyTo: "1346" };

  test("POST /2/tweets: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "posted", id: "1445", url: "https://x.com/i/status/1445" } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/tweets");
    expect(req.body).toEqual({ text: "BLOK 3 is out", reply: { in_reply_to_tweet_id: "1346" } });
  });

  test("a step that has started before sends nothing: maybe_posted", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_posted");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("x/delete-post@1", () => {
  const input = { postId: "1445" };

  test("DELETE /2/tweets/1445: what it sends and what it answers", async () => {
    const out = await deletePost(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deletePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/2/tweets/1445");
  });
});

describe("x/search-posts@1", () => {
  const input = { query: "blok" };

  test("GET /2/tweets/search/recent: what it sends and what it answers", async () => {
    const out = await searchPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { id: "1445", text: "blok", authorId: "7", username: "ada", createdAt: "2026-12-01T00:00:00.000Z", likes: 3, url: "https://x.com/i/status/1445" } ], cursor: "n1" } as any);
    fits(out, searchPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2/tweets/search/recent");
    expect(Object.fromEntries(req.query)).toEqual({ query: "blok", max_results: "10", "tweet.fields": "created_at,public_metrics,author_id", expansions: "author_id" });
  });

  test("nothing found: an empty page", async () => {
    fake.script({ path: "/2/tweets/search/recent", body: { meta: { result_count: 0 } } });
    expect(await searchPosts(input, ctx())).toEqual({ posts: [], cursor: null });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPost, { text: "BLOK 3 is out", replyTo: "1346" }, createPostContract, "/2/tweets"],
  [deletePost, { postId: "1445" }, deletePostContract, "/2/tweets/1445"],
  [searchPosts, { query: "blok" }, searchPostsContract, "/2/tweets/search/recent"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { x: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
