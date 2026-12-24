// The youtube nodes against the fake YouTube: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/channel";
import addToPlaylist from "../nodes/v1/youtube/add-to-playlist/add-to-playlist";
import addToPlaylistContract from "../nodes/v1/youtube/add-to-playlist/add-to-playlist.contract.json";
import uploadVideo from "../nodes/v1/youtube/upload-video/upload-video";
import uploadVideoContract from "../nodes/v1/youtube/upload-video/upload-video.contract.json";
import updateVideo from "../nodes/v1/youtube/update-video/update-video";
import updateVideoContract from "../nodes/v1/youtube/update-video/update-video.contract.json";
import getChannel from "../nodes/v1/youtube/get-channel/get-channel";
import getChannelContract from "../nodes/v1/youtube/get-channel/get-channel.contract.json";
import listPlaylistVideos from "../nodes/v1/youtube/list-playlist-videos/list-playlist-videos";
import listPlaylistVideosContract from "../nodes/v1/youtube/list-playlist-videos/list-playlist-videos.contract.json";
import createPlaylist from "../nodes/v1/youtube/create-playlist/create-playlist";
import createPlaylistContract from "../nodes/v1/youtube/create-playlist/create-playlist.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-youtube-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("youtube/add-to-playlist@1", () => {
  const input = { playlistId: "PL1", videoId: "v9" };

  test("POST /youtube/v3/playlistItems: what it sends and what it answers", async () => {
    const out = await addToPlaylist(input as any, ctx());
    expect(out).toEqual({ itemId: "i9", added: true } as any);
    fits(out, addToPlaylistContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/youtube/v3/playlistItems");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet" });
    expect(req.body).toEqual({ snippet: { playlistId: "PL1", resourceId: { kind: "youtube#video", videoId: "v9" } } });
  });

  test("already in it: not added again", async () => {
    expect(await addToPlaylist({ playlistId: "PL1", videoId: "v1" }, ctx())).toEqual({ itemId: "i1", added: false });
  });
});

describe("youtube/upload-video@1", () => {
  const input = { contentBase64: "aGk=", title: "Demo", tags: [ "blok" ] };

  test("POST /upload/youtube/v3/videos: what it sends and what it answers", async () => {
    const out = await uploadVideo(input as any, ctx());
    expect(out).toEqual({ status: "uploaded", videoId: "v1", url: "https://www.youtube.com/watch?v=v1" } as any);
    fits(out, uploadVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/upload/youtube/v3/videos");
    expect(Object.fromEntries(req.query)).toEqual({ uploadType: "multipart", part: "snippet,status" });
  });

  test("a step that has started before sends nothing: maybe_uploaded", async () => {
    const out = await uploadVideo(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_uploaded");
    fits(out, uploadVideoContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("private unless asked, and not made for kids", async () => {
    await uploadVideo(input, ctx());
    expect(String(fake.requests[0]!.body)).toContain('"status":{"privacyStatus":"private","selfDeclaredMadeForKids":false}');
  });
});

describe("youtube/update-video@1", () => {
  const input = { videoId: "v1", title: "New", privacy: "public" };

  test("PUT /youtube/v3/videos: what it sends and what it answers", async () => {
    const out = await updateVideo(input as any, ctx());
    expect(out).toEqual({ videoId: "v1" } as any);
    fits(out, updateVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/youtube/v3/videos");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet,status" });
    expect(req.body).toEqual({ id: "v1", snippet: { title: "New", description: "D", tags: [ "a" ], categoryId: "22" }, status: { privacyStatus: "public", license: "youtube", selfDeclaredMadeForKids: false } });
  });
});

describe("youtube/get-channel@1", () => {
  const input = { handle: "@blok" };

  test("GET /youtube/v3/channels: what it sends and what it answers", async () => {
    const out = await getChannel(input as any, ctx());
    expect(out).toEqual({ channelId: "UC1", title: "Blok", description: "", handle: "@blok", subscribers: 5, views: 90, videos: 3, uploadsPlaylistId: "UU1" } as any);
    fits(out, getChannelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/youtube/v3/channels");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet,statistics,contentDetails", forHandle: "@blok" });
  });
});

describe("youtube/list-playlist-videos@1", () => {
  const input = { playlistId: "UU1", limit: 5 };

  test("GET /youtube/v3/playlistItems: what it sends and what it answers", async () => {
    const out = await listPlaylistVideos(input as any, ctx());
    expect(out).toEqual({ videos: [ { itemId: "i1", videoId: "v1", title: "Demo", description: "", publishedAt: "2026-12-01T00:00:00Z", position: 0 } ], nextPageToken: "n" } as any);
    fits(out, listPlaylistVideosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/youtube/v3/playlistItems");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet,contentDetails", playlistId: "UU1", maxResults: "5" });
  });
});

describe("youtube/create-playlist@1", () => {
  const input = { title: "Lessons", privacy: "public" };

  test("POST /youtube/v3/playlists: what it sends and what it answers", async () => {
    const out = await createPlaylist(input as any, ctx());
    expect(out).toEqual({ status: "created", playlistId: "PL1" } as any);
    fits(out, createPlaylistContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/youtube/v3/playlists");
    expect(Object.fromEntries(req.query)).toEqual({ part: "snippet,status" });
    expect(req.body).toEqual({ snippet: { title: "Lessons" }, status: { privacyStatus: "public" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPlaylist(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPlaylistContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [addToPlaylist, { playlistId: "PL1", videoId: "v9" }, addToPlaylistContract, "/youtube/v3/playlistItems"],
  [uploadVideo, { contentBase64: "aGk=", title: "Demo", tags: [ "blok" ] }, uploadVideoContract, "/upload/youtube/v3/videos"],
  [updateVideo, { videoId: "v1", title: "New", privacy: "public" }, updateVideoContract, "/youtube/v3/videos"],
  [getChannel, { handle: "@blok" }, getChannelContract, "/youtube/v3/channels"],
  [listPlaylistVideos, { playlistId: "UU1", limit: 5 }, listPlaylistVideosContract, "/youtube/v3/playlistItems"],
  [createPlaylist, { title: "Lessons", privacy: "public" }, createPlaylistContract, "/youtube/v3/playlists"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
