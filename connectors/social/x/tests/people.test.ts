// The x nodes against the fake X: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/people";
import getUser from "../nodes/v1/x/get-user/get-user";
import getUserContract from "../nodes/v1/x/get-user/get-user.contract.json";
import listUserPosts from "../nodes/v1/x/list-user-posts/list-user-posts";
import listUserPostsContract from "../nodes/v1/x/list-user-posts/list-user-posts.contract.json";
import likePost from "../nodes/v1/x/like-post/like-post";
import likePostContract from "../nodes/v1/x/like-post/like-post.contract.json";
import repost from "../nodes/v1/x/repost/repost";
import repostContract from "../nodes/v1/x/repost/repost.contract.json";
import sendMessage from "../nodes/v1/x/send-message/send-message";
import sendMessageContract from "../nodes/v1/x/send-message/send-message.contract.json";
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

describe("x/get-user@1", () => {
  const input = { username: "ada" };

  test("GET /2/users/by/username/ada: what it sends and what it answers", async () => {
    const out = await getUser(input as any, ctx());
    expect(out).toEqual({ id: "7", username: "ada", name: "Ada", description: "", followers: 3, following: 2, posts: 9, verified: false, createdAt: null } as any);
    fits(out, getUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2/users/by/username/ada");
    expect(Object.fromEntries(req.query)).toEqual({ "user.fields": "created_at,description,public_metrics,verified" });
  });

  test("no such user, as X says it: not_found", async () => {
    fake.script({ path: "/2/users/by/username/ada", status: 200, body: { errors: [{ detail: "Could not find user with username: [ada]." }] } });
    expect((await failure(getUser(input, ctx()), getUserContract, conn)).code).toBe("not_found");
  });
});

describe("x/list-user-posts@1", () => {
  const input = { userId: "7", sinceId: "99" };

  test("GET /2/users/7/tweets: what it sends and what it answers", async () => {
    const out = await listUserPosts(input as any, ctx());
    expect(out).toEqual({ posts: [ { id: "100", text: "Hi", createdAt: "2026-12-01T00:00:00.000Z", likes: 1, reposts: 0, replies: 0, url: "https://x.com/i/status/100" } ], newestId: "100", cursor: null } as any);
    fits(out, listUserPostsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2/users/7/tweets");
    expect(Object.fromEntries(req.query)).toEqual({ max_results: "10", since_id: "99", exclude: "replies,retweets", "tweet.fields": "created_at,public_metrics" });
  });
});

describe("x/like-post@1", () => {
  const input = { postId: "100" };

  test("POST /2/users/7/likes: what it sends and what it answers", async () => {
    const out = await likePost(input as any, ctx());
    expect(out).toEqual({ liked: true } as any);
    fits(out, likePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/users/7/likes");
    expect(req.body).toEqual({ tweet_id: "100" });
  });
});

describe("x/repost@1", () => {
  const input = { postId: "100" };

  test("POST /2/users/7/retweets: what it sends and what it answers", async () => {
    const out = await repost(input as any, ctx());
    expect(out).toEqual({ reposted: true } as any);
    fits(out, repostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/users/7/retweets");
    expect(req.body).toEqual({ tweet_id: "100" });
  });
});

describe("x/send-message@1", () => {
  const input = { userId: "8", text: "Hi" };

  test("POST /2/dm_conversations/with/8/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", conversationId: "7-8", eventId: "e1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2/dm_conversations/with/8/messages");
    expect(req.body).toEqual({ text: "Hi" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getUser, { username: "ada" }, getUserContract, "/2/users/by/username/ada"],
  [listUserPosts, { userId: "7", sinceId: "99" }, listUserPostsContract, "/2/users/7/tweets"],
  [likePost, { postId: "100" }, likePostContract, "/2/users/7/likes"],
  [repost, { postId: "100" }, repostContract, "/2/users/7/retweets"],
  [sendMessage, { userId: "8", text: "Hi" }, sendMessageContract, "/2/dm_conversations/with/8/messages"],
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
    const e: any = await run(input, ctx({ connections: { x: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
