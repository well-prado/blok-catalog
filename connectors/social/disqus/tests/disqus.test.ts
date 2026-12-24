// The disqus nodes against the fake Disqus: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listComments from "../nodes/v1/disqus/list-comments/list-comments";
import listCommentsContract from "../nodes/v1/disqus/list-comments/list-comments.contract.json";
import listThreads from "../nodes/v1/disqus/list-threads/list-threads";
import listThreadsContract from "../nodes/v1/disqus/list-threads/list-threads.contract.json";
import getForum from "../nodes/v1/disqus/get-forum/get-forum";
import getForumContract from "../nodes/v1/disqus/get-forum/get-forum.contract.json";
import reply from "../nodes/v1/disqus/reply/reply";
import replyContract from "../nodes/v1/disqus/reply/reply.contract.json";
import moderate from "../nodes/v1/disqus/moderate/moderate";
import moderateContract from "../nodes/v1/disqus/moderate/moderate.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { secretKey: "fake-disqus-secretkey", accessToken: "fake-disqus-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { disqus: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("disqus/list-comments@1", () => {
  const input = { forum: "bobross", show: [ "unapproved", "spam" ] };

  test("GET /forums/listPosts.json: what it sends and what it answers", async () => {
    const out = await listComments(input as any, ctx());
    expect(out).toEqual({ comments: [ { postId: "1", threadId: "9", parentId: null, author: "Bob", text: "Hi", createdAt: "2026-01-01T00:00:00Z", likes: 1, approved: true, spam: false, deleted: false } ], nextCursor: "c2" } as any);
    fits(out, listCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/forums/listPosts.json");
    expect(Object.fromEntries(req.query)).toEqual({ forum: "bobross", limit: "25", include: "spam", api_secret: "fake-disqus-secretkey", access_token: "fake-disqus-accesstoken" });
  });

  test("a list goes as a repeated name", async () => {
    await listComments(input as any, ctx());
    expect(fake.requests[0]!.query.getAll("include")).toEqual(["unapproved", "spam"]);
  });

  test.each([[13, "rate_limited"], [22, "forbidden"], [18, "unauthorized"], [2, "invalid_input"]])("HTTP 400 with Disqus's code %d: %s", async (code, common) => {
    fake.script({ path: "/forums/listPosts.json", status: 400, body: { code, response: "the reason given" } });
    const e = await failure(listComments(input as any, ctx()), listCommentsContract, conn);
    expect(e.code).toBe(common);
    expect(e.message).toContain("the reason given");
  });
});

describe("disqus/list-threads@1", () => {
  const input = { forum: "bobross", url: "https://example.com/a" };

  test("GET /threads/list.json: what it sends and what it answers", async () => {
    const out = await listThreads(input as any, ctx());
    expect(out).toEqual({ threads: [ { threadId: "9", title: "Happy", url: "https://example.com/a", identifiers: [ "my-id" ], posts: 25, likes: 0, closed: false, createdAt: "2026-01-01T00:00:00Z" } ], nextCursor: null } as any);
    fits(out, listThreadsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/threads/list.json");
    expect(Object.fromEntries(req.query)).toEqual({ forum: "bobross", "thread:link": "https://example.com/a", limit: "25", api_secret: "fake-disqus-secretkey", access_token: "fake-disqus-accesstoken" });
  });
});

describe("disqus/get-forum@1", () => {
  const input = { forum: "bobross" };

  test("GET /forums/details.json: what it sends and what it answers", async () => {
    const out = await getForum(input as any, ctx());
    expect(out).toEqual({ forum: "bobross", name: "Bob Ross", url: null } as any);
    fits(out, getForumContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/forums/details.json");
    expect(Object.fromEntries(req.query)).toEqual({ forum: "bobross", api_secret: "fake-disqus-secretkey", access_token: "fake-disqus-accesstoken" });
  });
});

describe("disqus/reply@1", () => {
  const input = { text: "Hi", parentId: "5" };

  test("POST /posts/create.json: what it sends and what it answers", async () => {
    const out = await reply(input as any, ctx());
    expect(out).toEqual({ status: "created", comment: { postId: "1", threadId: "9", parentId: null, author: "Bob", text: "Hi", createdAt: "2026-01-01T00:00:00Z", likes: 1, approved: true, spam: false, deleted: false } } as any);
    fits(out, replyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/posts/create.json");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ message: "Hi", parent: "5" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await reply(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, replyContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("disqus/moderate@1", () => {
  const input = { commentIds: [ "1", "2" ], action: "approve" };

  test("POST /posts/approve.json: what it sends and what it answers", async () => {
    const out = await moderate(input as any, ctx());
    expect(out).toEqual({ commentIds: [ "2", "1" ] } as any);
    fits(out, moderateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/posts/approve.json");
    expect(Object.fromEntries(req.query)).toEqual({ api_secret: "fake-disqus-secretkey", access_token: "fake-disqus-accesstoken" });
  });

  test("every id goes, as a repeated field", async () => {
    await moderate(input as any, ctx());
    expect(new URLSearchParams(fake.requests[0]!.body).getAll("post")).toEqual(["1", "2"]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listComments, { forum: "bobross", show: [ "unapproved", "spam" ] }, listCommentsContract, "/forums/listPosts.json"],
  [listThreads, { forum: "bobross", url: "https://example.com/a" }, listThreadsContract, "/threads/list.json"],
  [getForum, { forum: "bobross" }, getForumContract, "/forums/details.json"],
  [reply, { text: "Hi", parentId: "5" }, replyContract, "/posts/create.json"],
  [moderate, { commentIds: [ "1", "2" ], action: "approve" }, moderateContract, "/posts/approve.json"],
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
    const e: any = await run(input, ctx({ connections: { disqus: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
