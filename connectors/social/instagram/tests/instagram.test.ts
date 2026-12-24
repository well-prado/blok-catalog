// The instagram nodes against the fake the Instagram API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createMedia from "../nodes/v1/instagram/create-media/create-media";
import createMediaContract from "../nodes/v1/instagram/create-media/create-media.contract.json";
import getMediaStatus from "../nodes/v1/instagram/get-media-status/get-media-status";
import getMediaStatusContract from "../nodes/v1/instagram/get-media-status/get-media-status.contract.json";
import publishMedia from "../nodes/v1/instagram/publish-media/publish-media";
import publishMediaContract from "../nodes/v1/instagram/publish-media/publish-media.contract.json";
import listMedia from "../nodes/v1/instagram/list-media/list-media";
import listMediaContract from "../nodes/v1/instagram/list-media/list-media.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-instagram-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { instagram: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("instagram/create-media@1", () => {
  const input = { accountId: "9001", imageUrl: "https://example.com/a.jpg", caption: "Hi" };

  test("POST /9001/media: what it sends and what it answers", async () => {
    const out = await createMedia(input as any, ctx());
    expect(out).toEqual({ id: "c1" } as any);
    fits(out, createMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/9001/media");
    expect(req.body).toEqual({ image_url: "https://example.com/a.jpg", caption: "Hi" });
  });

  test("a video is a reel, children make a carousel", async () => {
    await createMedia({ accountId: "9001", videoUrl: "https://example.com/a.mp4" }, ctx());
    await createMedia({ accountId: "9001", children: ["c1", "c2"] }, ctx());
    expect(fake.requests.map((r) => r.body)).toEqual([
      { video_url: "https://example.com/a.mp4", media_type: "REELS" },
      { media_type: "CAROUSEL", children: "c1,c2" },
    ]);
  });

  test.each([
    [190, "unauthorized"],
    [200, "forbidden"],
    [4, "rate_limited"],
    [2, "upstream_unavailable"],
    [100, "invalid_input"],
  ])("HTTP 400 with the Graph API code %d: %s", async (theirs, ours) => {
    fake.script({ path: "/9001/media", status: 400, body: { error: { message: "no", type: "OAuthException", code: theirs } } });
    expect((await failure(createMedia(input as any, ctx()), createMediaContract, conn)).code).toBe(ours);
  });
});

describe("instagram/get-media-status@1", () => {
  const input = { containerId: "c1" };

  test("GET /c1: what it sends and what it answers", async () => {
    const out = await getMediaStatus(input as any, ctx());
    expect(out).toEqual({ mediaStatus: "FINISHED", ready: true } as any);
    fits(out, getMediaStatusContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/c1");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "status_code" });
  });
});

describe("instagram/publish-media@1", () => {
  const input = { accountId: "9001", containerId: "c1" };

  test("POST /9001/media_publish: what it sends and what it answers", async () => {
    const out = await publishMedia(input as any, ctx());
    expect(out).toEqual({ status: "posted", id: "m1" } as any);
    fits(out, publishMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/9001/media_publish");
    expect(req.body).toEqual({ creation_id: "c1" });
  });

  test("a step that has started before sends nothing: maybe_posted", async () => {
    const out = await publishMedia(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_posted");
    fits(out, publishMediaContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("instagram/list-media@1", () => {
  const input = { accountId: "9001" };

  test("GET /9001/media: what it sends and what it answers", async () => {
    const out = await listMedia(input as any, ctx());
    expect(out).toEqual({ media: [ { id: "m1", type: "IMAGE", caption: "", url: "https://www.instagram.com/p/m1/", likes: 3, comments: 1, publishedAt: "2026-12-01T00:00:00+0000" } ], cursor: null } as any);
    fits(out, listMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/9001/media");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,media_type,caption,permalink,like_count,comments_count,timestamp", limit: "25" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createMedia, { accountId: "9001", imageUrl: "https://example.com/a.jpg", caption: "Hi" }, createMediaContract, "/9001/media"],
  [getMediaStatus, { containerId: "c1" }, getMediaStatusContract, "/c1"],
  [publishMedia, { accountId: "9001", containerId: "c1" }, publishMediaContract, "/9001/media_publish"],
  [listMedia, { accountId: "9001" }, listMediaContract, "/9001/media"],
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
    const e: any = await run(input, ctx({ connections: { instagram: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
