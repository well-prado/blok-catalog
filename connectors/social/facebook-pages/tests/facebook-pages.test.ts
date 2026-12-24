// The facebook-pages nodes against the fake the Facebook Graph API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPost from "../nodes/v1/facebook-pages/create-post/create-post";
import createPostContract from "../nodes/v1/facebook-pages/create-post/create-post.contract.json";
import createPhotoPost from "../nodes/v1/facebook-pages/create-photo-post/create-photo-post";
import createPhotoPostContract from "../nodes/v1/facebook-pages/create-photo-post/create-photo-post.contract.json";
import listPosts from "../nodes/v1/facebook-pages/list-posts/list-posts";
import listPostsContract from "../nodes/v1/facebook-pages/list-posts/list-posts.contract.json";
import replyComment from "../nodes/v1/facebook-pages/reply-comment/reply-comment";
import replyCommentContract from "../nodes/v1/facebook-pages/reply-comment/reply-comment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-facebook-pages-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "facebook-pages": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("facebook-pages/create-post@1", () => {
  const input = { pageId: "1010", message: "BLOK 3 is out", link: "https://example.com" };

  test("POST /1010/feed: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "posted", id: "1010_55" } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1010/feed");
    expect(req.body).toEqual({ message: "BLOK 3 is out", link: "https://example.com" });
  });

  test("a step that has started before sends nothing: maybe_posted", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_posted");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([
    [190, "unauthorized"],
    [200, "forbidden"],
    [4, "rate_limited"],
    [2, "upstream_unavailable"],
    [100, "invalid_input"],
  ])("HTTP 400 with the Graph API code %d: %s", async (theirs, ours) => {
    fake.script({ path: "/1010/feed", status: 400, body: { error: { message: "no", type: "OAuthException", code: theirs } } });
    expect((await failure(createPost(input as any, ctx()), createPostContract, conn)).code).toBe(ours);
  });
});

describe("facebook-pages/create-photo-post@1", () => {
  const input = { pageId: "1010", imageUrl: "https://example.com/a.jpg", caption: "Hi" };

  test("POST /1010/photos: what it sends and what it answers", async () => {
    const out = await createPhotoPost(input as any, ctx());
    expect(out).toEqual({ status: "posted", photoId: "77", postId: "1010_77" } as any);
    fits(out, createPhotoPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1010/photos");
    expect(req.body).toEqual({ url: "https://example.com/a.jpg", caption: "Hi" });
  });

  test("a step that has started before sends nothing: maybe_posted", async () => {
    const out = await createPhotoPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_posted");
    fits(out, createPhotoPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("facebook-pages/list-posts@1", () => {
  const input = { pageId: "1010" };

  test("GET /1010/posts: what it sends and what it answers", async () => {
    const out = await listPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { id: "1010_55", message: "Hi", createdAt: "2026-12-01T00:00:00+0000", url: null } ], cursor: "c2" } as any);
    fits(out, listPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1010/posts");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,message,created_time,permalink_url", limit: "25" });
  });
});

describe("facebook-pages/reply-comment@1", () => {
  const input = { objectId: "1010_55", message: "Thanks!" };

  test("POST /1010_55/comments: what it sends and what it answers", async () => {
    const out = await replyComment(input as any, ctx());
    expect(out).toEqual({ status: "posted", id: "55_9" } as any);
    fits(out, replyCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1010_55/comments");
    expect(req.body).toEqual({ message: "Thanks!" });
  });

  test("a step that has started before sends nothing: maybe_posted", async () => {
    const out = await replyComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_posted");
    fits(out, replyCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPost, { pageId: "1010", message: "BLOK 3 is out", link: "https://example.com" }, createPostContract, "/1010/feed"],
  [createPhotoPost, { pageId: "1010", imageUrl: "https://example.com/a.jpg", caption: "Hi" }, createPhotoPostContract, "/1010/photos"],
  [listPosts, { pageId: "1010" }, listPostsContract, "/1010/posts"],
  [replyComment, { objectId: "1010_55", message: "Thanks!" }, replyCommentContract, "/1010_55/comments"],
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
    const e: any = await run(input, ctx({ connections: { "facebook-pages": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
