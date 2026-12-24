// The ghost nodes against the fake Ghost: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPost from "../nodes/v1/ghost/create-post/create-post";
import createPostContract from "../nodes/v1/ghost/create-post/create-post.contract.json";
import listPosts from "../nodes/v1/ghost/list-posts/list-posts";
import listPostsContract from "../nodes/v1/ghost/list-posts/list-posts.contract.json";
import createMember from "../nodes/v1/ghost/create-member/create-member";
import createMemberContract from "../nodes/v1/ghost/create-member/create-member.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { adminKey: "fake:00ff" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { ghost: { ...conn, url: fake.url } },
  ...over,
});

describe("ghost/create-post@1", () => {
  const input = { title: "Hello", html: "<p>Hi</p>", tags: [ "News" ] };

  test("POST /ghost/api/admin/posts/: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "created", post: { id: "p1", title: "Hello", slug: "hello", status: "draft", url: "https://blog.example.com/p/1/", publishedAt: null } } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/ghost/api/admin/posts/");
    expect(Object.fromEntries(req.query)).toEqual({ source: "html" });
    expect(req.body).toEqual({ posts: [ { title: "Hello", html: "<p>Hi</p>", status: "draft", tags: [ "News" ] } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("ghost/list-posts@1", () => {
  const input = { filter: "status:draft" };

  test("GET /ghost/api/admin/posts/: what it sends and what it answers", async () => {
    const out = await listPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { id: "p1", title: "Hello", slug: "hello", status: "draft", url: "https://blog.example.com/p/1/", publishedAt: null } ], total: 1, more: false } as any);
    fits(out, listPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/ghost/api/admin/posts/");
    expect(Object.fromEntries(req.query)).toEqual({ filter: "status:draft", limit: "15" });
  });
});

describe("ghost/create-member@1", () => {
  const input = { email: "ada@example.com", name: "Ada" };

  test("POST /ghost/api/admin/members/: what it sends and what it answers", async () => {
    const out = await createMember(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "u1" } as any);
    fits(out, createMemberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/ghost/api/admin/members/");
    expect(req.body).toEqual({ members: [ { email: "ada@example.com", name: "Ada" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createMember(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createMemberContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPost, { title: "Hello", html: "<p>Hi</p>", tags: [ "News" ] }, createPostContract, "/ghost/api/admin/posts/"],
  [listPosts, { filter: "status:draft" }, listPostsContract, "/ghost/api/admin/posts/"],
  [createMember, { email: "ada@example.com", name: "Ada" }, createMemberContract, "/ghost/api/admin/members/"],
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
    const e: any = await run(input, ctx({ connections: { ghost: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
