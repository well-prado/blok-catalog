// The youtube nodes against the fake the YouTube Data API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchVideos from "../nodes/v1/youtube/search-videos/search-videos";
import searchVideosContract from "../nodes/v1/youtube/search-videos/search-videos.contract.json";
import getVideos from "../nodes/v1/youtube/get-videos/get-videos";
import getVideosContract from "../nodes/v1/youtube/get-videos/get-videos.contract.json";
import listComments from "../nodes/v1/youtube/list-comments/list-comments";
import listCommentsContract from "../nodes/v1/youtube/list-comments/list-comments.contract.json";
import replyComment from "../nodes/v1/youtube/reply-comment/reply-comment";
import replyCommentContract from "../nodes/v1/youtube/reply-comment/reply-comment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-youtube-apikey", accessToken: "fake-youtube-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("youtube/search-videos@1", () => {
  const input = { query: "blok" };

  test("GET /youtube/v3/search: what it sends and what it answers", async () => {
    const out = await searchVideos(input as any, ctx({ connections: { google: { ...conn, ...{ apiKey: "fake-youtube-apikey", accessToken: "fake-youtube-accesstoken" }, apiBase: fake.url } } }));
    expect(out).toEqual({ videos: [ { id: "v1", title: "BLOK", description: "Hi", channelId: "c1", channelTitle: "Ada", publishedAt: "2026-12-01T00:00:00Z", url: "https://www.youtube.com/watch?v=v1" } ], cursor: "n1" } as any);
    fits(out, searchVideosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/youtube/v3/search");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet", type: "video", q: "blok", maxResults: "10" });
  });

  test("a spent daily quota: quota_exceeded", async () => {
    fake.script({ path: "/youtube/v3/search", status: 403, body: { error: { code: 403, message: "quota", errors: [{ reason: "quotaExceeded" }] } } });
    expect((await failure(searchVideos(input, ctx()), searchVideosContract, conn)).code).toBe("quota_exceeded");
  });

  test("an API key alone is enough to read", async () => {
    await searchVideos(input, ctx({ connections: { google: { apiKey: "fake-youtube-apikey", apiBase: fake.url } } }));
    expect(fake.requests[0]!.headers.get("x-goog-api-key")).toBe("fake-youtube-apikey");
  });
});

describe("youtube/get-videos@1", () => {
  const input = { videoIds: [ "v1" ] };

  test("GET /youtube/v3/videos: what it sends and what it answers", async () => {
    const out = await getVideos(input as any, ctx({ connections: { google: { ...conn, ...{ apiKey: "fake-youtube-apikey", accessToken: "fake-youtube-accesstoken" }, apiBase: fake.url } } }));
    expect(out).toEqual({ videos: [ { id: "v1", title: "BLOK", description: "Hi", channelTitle: "Ada", duration: "PT4M13S", views: 120, likes: 9, comments: 0, tags: [] } ] } as any);
    fits(out, getVideosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/youtube/v3/videos");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet,contentDetails,statistics", id: "v1", maxResults: "50" });
  });
});

describe("youtube/list-comments@1", () => {
  const input = { videoId: "v1" };

  test("GET /youtube/v3/commentThreads: what it sends and what it answers", async () => {
    const out = await listComments(input as any, ctx({ connections: { google: { ...conn, ...{ apiKey: "fake-youtube-apikey", accessToken: "fake-youtube-accesstoken" }, apiBase: fake.url } } }));
    expect(out).toEqual({ comments: [ { id: "c1", author: "@bob", text: "Nice", likes: 2, replies: 0, publishedAt: "2026-12-01T00:00:00Z" } ], cursor: null } as any);
    fits(out, listCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/youtube/v3/commentThreads");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet", videoId: "v1", order: "time", textFormat: "plainText", maxResults: "20" });
  });
});

describe("youtube/reply-comment@1", () => {
  const input = { commentId: "c1", text: "Thanks!" };

  test("POST /youtube/v3/comments: what it sends and what it answers", async () => {
    const out = await replyComment(input as any, ctx({ connections: { google: { ...conn, ...{ accessToken: "fake-youtube-accesstoken" }, apiBase: fake.url } } }));
    expect(out).toEqual({ status: "posted", id: "c1.r1" } as any);
    fits(out, replyCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/youtube/v3/comments");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet" });
    expect(req.body).toEqual({ snippet: { parentId: "c1", textOriginal: "Thanks!" } });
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
  [searchVideos, { query: "blok" }, searchVideosContract, "/youtube/v3/search"],
  [getVideos, { videoIds: [ "v1" ] }, getVideosContract, "/youtube/v3/videos"],
  [listComments, { videoId: "v1" }, listCommentsContract, "/youtube/v3/commentThreads"],
  [replyComment, { commentId: "c1", text: "Thanks!" }, replyCommentContract, "/youtube/v3/comments"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
