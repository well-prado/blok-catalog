// The wordpress nodes against the fake WordPress: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPost from "../nodes/v1/wordpress/create-post/create-post";
import createPostContract from "../nodes/v1/wordpress/create-post/create-post.contract.json";
import updatePost from "../nodes/v1/wordpress/update-post/update-post";
import updatePostContract from "../nodes/v1/wordpress/update-post/update-post.contract.json";
import listPosts from "../nodes/v1/wordpress/list-posts/list-posts";
import listPostsContract from "../nodes/v1/wordpress/list-posts/list-posts.contract.json";
import uploadMedia from "../nodes/v1/wordpress/upload-media/upload-media";
import uploadMediaContract from "../nodes/v1/wordpress/upload-media/upload-media.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { user: "fake-wordpress-user", appPassword: "fake-wordpress-apppassword" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { wordpress: { ...conn, siteUrl: fake.url } },
  ...over,
});

describe("wordpress/create-post@1", () => {
  const input = { title: "Hello", content: "<p>Hi</p>", status: "publish" };

  test("POST /wp-json/wp/v2/posts: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 12, url: "https://blog.example.com/hello/", postStatus: "publish" } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wp/v2/posts");
    expect(req.body).toEqual({ title: "Hello", content: "<p>Hi</p>", status: "publish" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("wordpress/update-post@1", () => {
  const input = { postId: 12, status: "publish" };

  test("POST /wp-json/wp/v2/posts/12: what it sends and what it answers", async () => {
    const out = await updatePost(input as any, ctx());
    expect(out).toEqual({ id: 12, url: "https://blog.example.com/hello/", postStatus: "publish" } as any);
    fits(out, updatePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wp/v2/posts/12");
    expect(req.body).toEqual({ status: "publish" });
  });
});

describe("wordpress/list-posts@1", () => {
  const input = { search: "hello" };

  test("GET /wp-json/wp/v2/posts: what it sends and what it answers", async () => {
    const out = await listPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { id: 12, title: "Hello", excerpt: "<p>Hi</p>", slug: "hello", url: "https://blog.example.com/hello/", postStatus: "publish", publishedAt: "2026-12-01T00:00:00" } ], total: 1, pages: 1 } as any);
    fits(out, listPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wp/v2/posts");
    expect(Object.fromEntries(req.query)).toEqual({ search: "hello", page: "1", per_page: "10" });
  });
});

describe("wordpress/upload-media@1", () => {
  const input = { fileName: "ação.png", contentType: "image/png", contentBase64: "aGVsbG8=", altText: "Hi" };

  test("POST /wp-json/wp/v2/media: what it sends and what it answers", async () => {
    const out = await uploadMedia(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 30, url: "https://blog.example.com/a.png" } as any);
    fits(out, uploadMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wp/v2/media");
    expect(req.headers.get("content-type")).toStartWith("multipart/form-data; boundary=");
    expect(req.body).toContain('name="file"; filename="ação.png"\r\nContent-Type: image/png');
    expect(req.body).toMatch(/name="alt_text"\r\n\r\nHi\r\n/);
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await uploadMedia(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, uploadMediaContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the file's bytes are in the form", async () => {
    await uploadMedia(input, ctx());
    expect(fake.requests[0]!.body).toContain("\r\n\r\nhello\r\n");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPost, { title: "Hello", content: "<p>Hi</p>", status: "publish" }, createPostContract, "/wp-json/wp/v2/posts"],
  [updatePost, { postId: 12, status: "publish" }, updatePostContract, "/wp-json/wp/v2/posts/12"],
  [listPosts, { search: "hello" }, listPostsContract, "/wp-json/wp/v2/posts"],
  [uploadMedia, { fileName: "ação.png", contentType: "image/png", contentBase64: "aGVsbG8=", altText: "Hi" }, uploadMediaContract, "/wp-json/wp/v2/media"],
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
    const e: any = await run(input, ctx({ connections: { wordpress: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
