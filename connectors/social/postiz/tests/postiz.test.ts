// The postiz nodes against the fake Postiz: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listChannels from "../nodes/v1/postiz/list-channels/list-channels";
import listChannelsContract from "../nodes/v1/postiz/list-channels/list-channels.contract.json";
import createPost from "../nodes/v1/postiz/create-post/create-post";
import createPostContract from "../nodes/v1/postiz/create-post/create-post.contract.json";
import listPosts from "../nodes/v1/postiz/list-posts/list-posts";
import listPostsContract from "../nodes/v1/postiz/list-posts/list-posts.contract.json";
import deletePost from "../nodes/v1/postiz/delete-post/delete-post";
import deletePostContract from "../nodes/v1/postiz/delete-post/delete-post.contract.json";
import findSlot from "../nodes/v1/postiz/find-slot/find-slot";
import findSlotContract from "../nodes/v1/postiz/find-slot/find-slot.contract.json";
import uploadFromUrl from "../nodes/v1/postiz/upload-from-url/upload-from-url";
import uploadFromUrlContract from "../nodes/v1/postiz/upload-from-url/upload-from-url.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-postiz-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { postiz: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("postiz/list-channels@1", () => {
  const input = {};

  test("GET /integrations: what it sends and what it answers", async () => {
    const out = await listChannels(input as any, ctx());
    expect(out).toEqual({ channels: [ { channelId: "ch1", provider: "x", name: "Loja", handle: "loja", disabled: false } ] } as any);
    fits(out, listChannelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/integrations");
  });
});

describe("postiz/create-post@1", () => {
  const input = { mode: "schedule", at: "2026-02-01T10:00:00-03:00", channels: [ { channelId: "ch1", provider: "x", posts: [ { text: "Oi", images: [ { id: "f1", url: "https://uploads.postiz.com/a.png" } ] } ], settings: { who_can_reply_post: "everyone" } } ] };

  test("POST /posts: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "created", posts: [ { postId: "p1", channelId: "ch1" } ] } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/posts");
    expect(req.body).toEqual({ type: "schedule", date: "2026-02-01T13:00:00.000Z", shortLink: false, tags: [], posts: [ { integration: { id: "ch1" }, value: [ { content: "Oi", image: [ { id: "f1", path: "https://uploads.postiz.com/a.png" } ] } ], settings: { who_can_reply_post: "everyone", __type: "x" } } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("postiz/list-posts@1", () => {
  const input = { from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z" };

  test("GET /posts: what it sends and what it answers", async () => {
    const out = await listPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { postId: "p1", state: "published", at: "2026-01-01T00:00:00Z", text: "Oi", url: "https://x.com/loja/status/1", error: null, channelId: "ch1", provider: "x" } ] } as any);
    fits(out, listPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/posts");
    expect(Object.fromEntries(req.query)).toEqual({ startDate: "2026-01-01T00:00:00Z", endDate: "2026-02-01T00:00:00Z" });
  });
});

describe("postiz/delete-post@1", () => {
  const input = { postId: "p1" };

  test("DELETE /posts/p1: what it sends and what it answers", async () => {
    const out = await deletePost(input as any, ctx());
    expect(out).toEqual({ status: "deleted" } as any);
    fits(out, deletePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/posts/p1");
  });
});

describe("postiz/find-slot@1", () => {
  const input = { channelId: "ch1" };

  test("GET /find-slot/ch1: what it sends and what it answers", async () => {
    const out = await findSlot(input as any, ctx());
    expect(out).toEqual({ at: "2026-01-01T10:00:00.000Z" } as any);
    fits(out, findSlotContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/find-slot/ch1");
  });
});

describe("postiz/upload-from-url@1", () => {
  const input = { url: "https://example.com/a.png" };

  test("POST /upload-from-url: what it sends and what it answers", async () => {
    const out = await uploadFromUrl(input as any, ctx());
    expect(out).toEqual({ id: "f1", url: "https://uploads.postiz.com/a.png" } as any);
    fits(out, uploadFromUrlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/upload-from-url");
    expect(req.body).toEqual({ url: "https://example.com/a.png" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listChannels, {}, listChannelsContract, "/integrations"],
  [createPost, { mode: "schedule", at: "2026-02-01T10:00:00-03:00", channels: [ { channelId: "ch1", provider: "x", posts: [ { text: "Oi", images: [ { id: "f1", url: "https://uploads.postiz.com/a.png" } ] } ], settings: { who_can_reply_post: "everyone" } } ] }, createPostContract, "/posts"],
  [listPosts, { from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z" }, listPostsContract, "/posts"],
  [deletePost, { postId: "p1" }, deletePostContract, "/posts/p1"],
  [findSlot, { channelId: "ch1" }, findSlotContract, "/find-slot/ch1"],
  [uploadFromUrl, { url: "https://example.com/a.png" }, uploadFromUrlContract, "/upload-from-url"],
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
    const e: any = await run(input, ctx({ connections: { postiz: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
