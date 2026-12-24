// The bluesky nodes against the fake Bluesky: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPost from "../nodes/v1/bluesky/create-post/create-post";
import createPostContract from "../nodes/v1/bluesky/create-post/create-post.contract.json";
import deletePost from "../nodes/v1/bluesky/delete-post/delete-post";
import deletePostContract from "../nodes/v1/bluesky/delete-post/delete-post.contract.json";
import getProfile from "../nodes/v1/bluesky/get-profile/get-profile";
import getProfileContract from "../nodes/v1/bluesky/get-profile/get-profile.contract.json";
import listPosts from "../nodes/v1/bluesky/list-posts/list-posts";
import listPostsContract from "../nodes/v1/bluesky/list-posts/list-posts.contract.json";
import searchPosts from "../nodes/v1/bluesky/search-posts/search-posts";
import searchPostsContract from "../nodes/v1/bluesky/search-posts/search-posts.contract.json";
import listNotifications from "../nodes/v1/bluesky/list-notifications/list-notifications";
import listNotificationsContract from "../nodes/v1/bluesky/list-notifications/list-notifications.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { identifier: "fake-bluesky-identifier", appPassword: "fake-bluesky-apppassword" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { bluesky: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("bluesky/create-post@1", () => {
  const input = { text: "Ação já! https://example.com/a. #promo", langs: [ "pt-BR" ], createdAt: "2026-01-01T00:00:00Z", images: [ { contentBase64: "aGk=", alt: "Um gato", contentType: "image/png" } ] };

  test("POST /xrpc/com.atproto.repo.createRecord: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "sent", uri: "at://did:plc:loja/app.bsky.feed.post/3k1", cid: "bafy1", url: "https://bsky.app/profile/loja.test/post/3k1" } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/xrpc/com.atproto.repo.createRecord");
    expect(req.body).toEqual({ repo: "did:plc:loja", collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text: "Ação já! https://example.com/a. #promo", createdAt: "2026-01-01T00:00:00Z", langs: [ "pt-BR" ], embed: { $type: "app.bsky.embed.images", images: [ { image: { $type: "blob", ref: { $link: "bafk1" }, mimeType: "image/png", size: 2 }, alt: "Um gato" } ] }, facets: [ { index: { byteStart: 12, byteEnd: 33 }, features: [ { $type: "app.bsky.richtext.facet#link", uri: "https://example.com/a" } ] }, { index: { byteStart: 35, byteEnd: 41 }, features: [ { $type: "app.bsky.richtext.facet#tag", tag: "promo" } ] } ] } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  const record = () => fake.requests.at(-1)!.body.record;

  test("a mention of somebody who exists, and one of nobody", async () => {
    await createPost({ text: "Oi @ana.test e @ninguem.test" }, ctx());
    expect(record().facets).toEqual([{ index: { byteStart: 3, byteEnd: 12 }, features: [{ $type: "app.bsky.richtext.facet#mention", did: "did:plc:ana" }] }]);
  });

  test("a reply keeps the thread's first post as its root", async () => {
    await createPost({ text: "a", replyTo: "at://did:plc:ana/app.bsky.feed.post/3k2" }, ctx());
    const first = { uri: "at://did:plc:ana/app.bsky.feed.post/3k2", cid: "bafy2" };
    expect(record().reply).toEqual({ root: first, parent: first });
    await createPost({ text: "a", replyTo: "at://did:plc:ana/app.bsky.feed.post/3k3" }, ctx());
    expect(record().reply).toEqual({ root: { uri: first.uri, cid: "bafy0" }, parent: { uri: "at://did:plc:ana/app.bsky.feed.post/3k3", cid: "bafy2" } });
  });

  test("a link's card, and no facets for a plain text", async () => {
    await createPost({ text: "a", link: { url: "https://example.com", title: "T" } }, ctx());
    expect(record().embed).toEqual({ $type: "app.bsky.embed.external", external: { uri: "https://example.com", title: "T", description: "" } });
    expect(record().facets).toBeUndefined();
  });

  test("one sign-in serves many calls; an expired session signs in again", async () => {
    const mine = () => ctx({ connections: { bluesky: { ...conn, identifier: "session.test", apiBase: fake.url } } });
    const logins = () => fake.requests.filter((r) => r.path === "/xrpc/com.atproto.server.createSession").length;
    await createPost({ text: "a" }, mine());
    await createPost({ text: "b" }, mine());
    expect(logins()).toBe(1);
    fake.script({ path: "/xrpc/com.atproto.repo.createRecord", status: 400, body: { error: "ExpiredToken", message: "Token has expired" } });
    expect((await failure(createPost({ text: "c" }, mine()), createPostContract, conn)).code).toBe("unauthorized");
    await createPost({ text: "d" }, mine());
    expect(logins()).toBe(2);
  });
});

describe("bluesky/delete-post@1", () => {
  const input = { uri: "at://did:plc:loja/app.bsky.feed.post/3k1" };

  test("POST /xrpc/com.atproto.repo.deleteRecord: what it sends and what it answers", async () => {
    const out = await deletePost(input as any, ctx());
    expect(out).toEqual({ status: "deleted" } as any);
    fits(out, deletePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/xrpc/com.atproto.repo.deleteRecord");
    expect(req.body).toEqual({ repo: "did:plc:loja", collection: "app.bsky.feed.post", rkey: "3k1" });
  });
});

describe("bluesky/get-profile@1", () => {
  const input = { actor: "bsky.app" };

  test("GET /xrpc/app.bsky.actor.getProfile: what it sends and what it answers", async () => {
    const out = await getProfile(input as any, ctx());
    expect(out).toEqual({ did: "did:plc:z", handle: "bsky.app", name: "Bluesky", description: "", followers: 9, follows: 1, posts: 5, avatarUrl: null } as any);
    fits(out, getProfileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/xrpc/app.bsky.actor.getProfile");
    expect(Object.fromEntries(req.query)).toEqual({ actor: "bsky.app" });
  });

  test("nobody by that name: not_found", async () => {
    fake.script({ path: "/xrpc/app.bsky.actor.getProfile", status: 400, body: { error: "InvalidRequest", message: "Profile not found" } });
    expect((await failure(getProfile(input, ctx()), getProfileContract, conn)).code).toBe("not_found");
  });
});

describe("bluesky/list-posts@1", () => {
  const input = { actor: "bsky.app", limit: 2 };

  test("GET /xrpc/app.bsky.feed.getAuthorFeed: what it sends and what it answers", async () => {
    const out = await listPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { uri: "at://did:plc:z/app.bsky.feed.post/3k1", cid: "bafy1", url: "https://bsky.app/profile/did:plc:z/post/3k1", author: "bsky.app", text: "Oi", createdAt: "2026-01-01T00:00:00Z", likes: 3, reposts: 1, replies: 0 } ], nextCursor: "c1" } as any);
    fits(out, listPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/xrpc/app.bsky.feed.getAuthorFeed");
    expect(Object.fromEntries(req.query)).toEqual({ actor: "bsky.app", filter: "posts_no_replies", limit: "2" });
  });
});

describe("bluesky/search-posts@1", () => {
  const input = { query: "blok", limit: 2 };

  test("GET /xrpc/app.bsky.feed.searchPosts: what it sends and what it answers", async () => {
    const out = await searchPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { uri: "at://did:plc:z/app.bsky.feed.post/3k1", cid: "bafy1", url: "https://bsky.app/profile/did:plc:z/post/3k1", author: "bsky.app", text: "Oi", createdAt: "2026-01-01T00:00:00Z", likes: 3, reposts: 1, replies: 0 } ], nextCursor: "c1" } as any);
    fits(out, searchPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/xrpc/app.bsky.feed.searchPosts");
    expect(Object.fromEntries(req.query)).toEqual({ q: "blok", limit: "2" });
  });
});

describe("bluesky/list-notifications@1", () => {
  const input = { reasons: [ "reply", "mention" ], limit: 5 };

  test("GET /xrpc/app.bsky.notification.listNotifications: what it sends and what it answers", async () => {
    const out = await listNotifications(input as any, ctx());
    expect(out).toEqual({ notifications: [ { uri: "at://did:plc:ana/app.bsky.feed.post/3k9", reason: "reply", author: "ana.test", text: "Quero!", about: "at://did:plc:loja/app.bsky.feed.post/3k1", at: "2026-01-01T00:00:00Z", read: false } ], nextCursor: null } as any);
    fits(out, listNotificationsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/xrpc/app.bsky.notification.listNotifications");
  });

  test("the reasons go one by one", async () => {
    await listNotifications(input, ctx());
    expect(fake.requests.at(-1)!.query.getAll("reasons")).toEqual(["reply", "mention"]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPost, { text: "Ação já! https://example.com/a. #promo", langs: [ "pt-BR" ], createdAt: "2026-01-01T00:00:00Z", images: [ { contentBase64: "aGk=", alt: "Um gato", contentType: "image/png" } ] }, createPostContract, "/xrpc/com.atproto.repo.createRecord"],
  [deletePost, { uri: "at://did:plc:loja/app.bsky.feed.post/3k1" }, deletePostContract, "/xrpc/com.atproto.repo.deleteRecord"],
  [getProfile, { actor: "bsky.app" }, getProfileContract, "/xrpc/app.bsky.actor.getProfile"],
  [listPosts, { actor: "bsky.app", limit: 2 }, listPostsContract, "/xrpc/app.bsky.feed.getAuthorFeed"],
  [searchPosts, { query: "blok", limit: 2 }, searchPostsContract, "/xrpc/app.bsky.feed.searchPosts"],
  [listNotifications, { reasons: [ "reply", "mention" ], limit: 5 }, listNotificationsContract, "/xrpc/app.bsky.notification.listNotifications"],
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
    const e: any = await run(input, ctx({ connections: { bluesky: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
