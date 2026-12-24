// The supadata nodes against the fake Supadata: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getTranscript from "../nodes/v1/supadata/get-transcript/get-transcript";
import getTranscriptContract from "../nodes/v1/supadata/get-transcript/get-transcript.contract.json";
import getTranscriptJob from "../nodes/v1/supadata/get-transcript-job/get-transcript-job";
import getTranscriptJobContract from "../nodes/v1/supadata/get-transcript-job/get-transcript-job.contract.json";
import getPost from "../nodes/v1/supadata/get-post/get-post";
import getPostContract from "../nodes/v1/supadata/get-post/get-post.contract.json";
import listChannelVideos from "../nodes/v1/supadata/list-channel-videos/list-channel-videos";
import listChannelVideosContract from "../nodes/v1/supadata/list-channel-videos/list-channel-videos.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-supadata-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { supadata: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("supadata/get-transcript@1", () => {
  const input = { url: "https://youtu.be/x", language: "en" };

  test("GET /transcript: what it sends and what it answers", async () => {
    const out = await getTranscript(input as any, ctx());
    expect(out).toEqual({ status: "done", language: "en", text: "Hi", segments: [ { text: "Hi", startMs: 0, ms: 1500 } ] } as any);
    fits(out, getTranscriptContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/transcript");
    expect(Object.fromEntries(req.query)).toEqual({ url: "https://youtu.be/x", lang: "en" });
  });

  test("a long video: a job", async () => {
    fake.script({ path: "/transcript", status: 202, body: { jobId: "j1" } });
    expect(await getTranscript({ url: "https://youtu.be/x" }, ctx())).toEqual({ status: "processing", jobId: "j1" });
  });

  test("no transcript, told with a 206: not_found; a spent plan: quota_exceeded", async () => {
    fake.script({ path: "/transcript", status: 206, body: { error: "transcript-unavailable", message: "Transcript Unavailable", details: "No transcript is available for this video" } });
    expect((await failure(getTranscript(input, ctx()), getTranscriptContract, conn)).code).toBe("not_found");
    fake.script({ path: "/transcript", status: 429, body: { error: "limit-exceeded", message: "Limit Exceeded", details: "no credits", upgradeUrl: "https://dash" } });
    expect((await failure(getTranscript(input, ctx()), getTranscriptContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("supadata/get-transcript-job@1", () => {
  const input = { jobId: "j1" };

  test("GET /transcript/j1: what it sends and what it answers", async () => {
    const out = await getTranscriptJob(input as any, ctx());
    expect(out).toEqual({ status: "done", language: "en", text: "Hi", segments: [ { text: "Hi", startMs: 0, ms: 1500 } ] } as any);
    fits(out, getTranscriptJobContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/transcript/j1");
  });

  test("still being made, and failed", async () => {
    fake.script({ path: "/transcript/j1", body: { status: "active" } });
    expect(await getTranscriptJob(input, ctx())).toEqual({ status: "processing" });
    fake.script({ path: "/transcript/j1", body: { status: "failed", error: { error: "internal-error", message: "Internal", details: "no audio" } } });
    expect(await getTranscriptJob(input, ctx())).toEqual({ status: "failed", error: "no audio" });
  });
});

describe("supadata/get-post@1", () => {
  const input = { url: "https://youtu.be/x" };

  test("GET /metadata: what it sends and what it answers", async () => {
    const out = await getPost(input as any, ctx());
    expect(out).toEqual({ id: "x", platform: "youtube", type: "video", url: "https://www.youtube.com/watch?v=x", title: "Hi", description: null, author: "ada", views: 10, likes: 2, comments: 1, shares: null, tags: [ "a" ], createdAt: "2026-01-01T00:00:00Z" } as any);
    fits(out, getPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/metadata");
    expect(Object.fromEntries(req.query)).toEqual({ url: "https://youtu.be/x" });
  });
});

describe("supadata/list-channel-videos@1", () => {
  const input = { channel: "@ada", limit: 5 };

  test("GET /youtube/channel/videos: what it sends and what it answers", async () => {
    const out = await listChannelVideos(input as any, ctx());
    expect(out).toEqual({ videoIds: [ "x" ], shortIds: [], liveIds: [] } as any);
    fits(out, listChannelVideosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/youtube/channel/videos");
    expect(Object.fromEntries(req.query)).toEqual({ id: "@ada", limit: "5" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getTranscript, { url: "https://youtu.be/x", language: "en" }, getTranscriptContract, "/transcript"],
  [getTranscriptJob, { jobId: "j1" }, getTranscriptJobContract, "/transcript/j1"],
  [getPost, { url: "https://youtu.be/x" }, getPostContract, "/metadata"],
  [listChannelVideos, { channel: "@ada", limit: 5 }, listChannelVideosContract, "/youtube/channel/videos"],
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
    const e: any = await run(input, ctx({ connections: { supadata: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
