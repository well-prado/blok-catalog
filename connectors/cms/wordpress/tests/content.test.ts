// The wordpress nodes against the fake WordPress: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/content";
import getPost from "../nodes/v1/wordpress/get-post/get-post";
import getPostContract from "../nodes/v1/wordpress/get-post/get-post.contract.json";
import deletePost from "../nodes/v1/wordpress/delete-post/delete-post";
import deletePostContract from "../nodes/v1/wordpress/delete-post/delete-post.contract.json";
import ensureTerm from "../nodes/v1/wordpress/ensure-term/ensure-term";
import ensureTermContract from "../nodes/v1/wordpress/ensure-term/ensure-term.contract.json";
import listTerms from "../nodes/v1/wordpress/list-terms/list-terms";
import listTermsContract from "../nodes/v1/wordpress/list-terms/list-terms.contract.json";
import listComments from "../nodes/v1/wordpress/list-comments/list-comments";
import listCommentsContract from "../nodes/v1/wordpress/list-comments/list-comments.contract.json";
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

describe("wordpress/get-post@1", () => {
  const input = { postId: 4 };

  test("GET /wp-json/wp/v2/posts/4: what it sends and what it answers", async () => {
    const out = await getPost(input as any, ctx());
    expect(out).toEqual({ id: 4, title: "Hi", content: "<p>Hi</p>", excerpt: "", slug: "hi", url: "https://blog/hi", postStatus: "publish", publishedAt: "2026-12-01T00:00:00", categoryIds: [ 1 ], tagIds: [], featuredMediaId: 0, meta: {} } as any);
    fits(out, getPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wp/v2/posts/4");
    expect(Object.fromEntries(req.query)).toEqual({ context: "edit" });
  });
});

describe("wordpress/delete-post@1", () => {
  const input = { postId: 4, type: "pages" };

  test("DELETE /wp-json/wp/v2/pages/4: what it sends and what it answers", async () => {
    const out = await deletePost(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deletePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/wp-json/wp/v2/pages/4");
    expect(Object.fromEntries(req.query)).toEqual({ force: "false" });
  });

  test("already gone: no error", async () => {
    expect(await deletePost({ postId: 99 }, ctx())).toEqual({ deleted: false });
  });
});

describe("wordpress/ensure-term@1", () => {
  const input = { taxonomy: "tags", name: "news" };

  test("POST /wp-json/wp/v2/tags: what it sends and what it answers", async () => {
    const out = await ensureTerm(input as any, ctx());
    expect(out).toEqual({ termId: 8, created: true } as any);
    fits(out, ensureTermContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wp/v2/tags");
    expect(req.body).toEqual({ name: "news" });
  });

  test("there already: its id", async () => {
    fake.script({ path: "/wp-json/wp/v2/tags", status: 400, body: { code: "term_exists", message: "A term with the name provided already exists with this parent.", data: { status: 400, term_id: 3 } } });
    expect(await ensureTerm(input as any, ctx())).toEqual({ termId: 3, created: false });
  });
});

describe("wordpress/list-terms@1", () => {
  const input = { taxonomy: "categories" };

  test("GET /wp-json/wp/v2/categories: what it sends and what it answers", async () => {
    const out = await listTerms(input as any, ctx());
    expect(out).toEqual({ terms: [ { id: 1, name: "Blog", slug: "blog", count: 3, parentId: 0 } ], total: 11, pages: 2 } as any);
    fits(out, listTermsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wp/v2/categories");
    expect(Object.fromEntries(req.query)).toEqual({ page: "1", per_page: "100" });
  });
});

describe("wordpress/list-comments@1", () => {
  const input = { status: "hold" };

  test("GET /wp-json/wp/v2/comments: what it sends and what it answers", async () => {
    const out = await listComments(input as any, ctx());
    expect(out).toEqual({ comments: [ { id: 2, postId: 4, author: "Bia", html: "<p>Nice</p>", status: "hold", createdAt: "2026-12-01T00:00:00", url: "https://blog/hi#c2" } ], total: 11, pages: 2 } as any);
    fits(out, listCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wp/v2/comments");
    expect(Object.fromEntries(req.query)).toEqual({ status: "hold", page: "1", per_page: "20" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getPost, { postId: 4 }, getPostContract, "/wp-json/wp/v2/posts/4"],
  [deletePost, { postId: 4, type: "pages" }, deletePostContract, "/wp-json/wp/v2/pages/4"],
  [ensureTerm, { taxonomy: "tags", name: "news" }, ensureTermContract, "/wp-json/wp/v2/tags"],
  [listTerms, { taxonomy: "categories" }, listTermsContract, "/wp-json/wp/v2/categories"],
  [listComments, { status: "hold" }, listCommentsContract, "/wp-json/wp/v2/comments"],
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
    if (status === 404 && ["wordpress/delete-post@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { wordpress: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
