// The spotify nodes against the fake Spotify: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchTracks from "../nodes/v1/spotify/search-tracks/search-tracks";
import searchTracksContract from "../nodes/v1/spotify/search-tracks/search-tracks.contract.json";
import createPlaylist from "../nodes/v1/spotify/create-playlist/create-playlist";
import createPlaylistContract from "../nodes/v1/spotify/create-playlist/create-playlist.contract.json";
import addToPlaylist from "../nodes/v1/spotify/add-to-playlist/add-to-playlist";
import addToPlaylistContract from "../nodes/v1/spotify/add-to-playlist/add-to-playlist.contract.json";
import recentlyPlayed from "../nodes/v1/spotify/recently-played/recently-played";
import recentlyPlayedContract from "../nodes/v1/spotify/recently-played/recently-played.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-spotify-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { spotify: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("spotify/search-tracks@1", () => {
  const input = { query: "aquarela", market: "BR" };

  test("GET /search: what it sends and what it answers", async () => {
    const out = await searchTracks(input as any, ctx());
    expect(out).toEqual({ tracks: [ { id: "t1", uri: "spotify:track:t1", name: "Aquarela", artists: [ "Toquinho" ], album: "Aquarela", durationMs: 250000, url: "https://open.spotify.com/track/t1" } ], total: 1 } as any);
    fits(out, searchTracksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/search");
    expect(Object.fromEntries(req.query)).toEqual({ q: "aquarela", type: "track", market: "BR", limit: "5" });
  });
});

describe("spotify/create-playlist@1", () => {
  const input = { name: "Focus" };

  test("POST /me/playlists: what it sends and what it answers", async () => {
    const out = await createPlaylist(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "p1", url: "https://open.spotify.com/playlist/p1" } as any);
    fits(out, createPlaylistContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/me/playlists");
    expect(req.body).toEqual({ name: "Focus", public: false });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPlaylist(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPlaylistContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("spotify/add-to-playlist@1", () => {
  const input = { playlistId: "p1", uris: [ "spotify:track:t1" ] };

  test("POST /playlists/p1/items: what it sends and what it answers", async () => {
    const out = await addToPlaylist(input as any, ctx());
    expect(out).toEqual({ status: "added", snapshotId: "s1" } as any);
    fits(out, addToPlaylistContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/playlists/p1/items");
    expect(req.body).toEqual({ uris: [ "spotify:track:t1" ] });
  });

  test("a step that has started before sends nothing: maybe_added", async () => {
    const out = await addToPlaylist(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_added");
    fits(out, addToPlaylistContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("spotify/recently-played@1", () => {
  const input = { limit: 1 };

  test("GET /me/player/recently-played: what it sends and what it answers", async () => {
    const out = await recentlyPlayed(input as any, ctx());
    expect(out).toEqual({ plays: [ { track: { id: "t1", uri: "spotify:track:t1", name: "Aquarela", artists: [ "Toquinho" ], album: "Aquarela", durationMs: 250000, url: "https://open.spotify.com/track/t1" }, playedAt: "2026-12-24T10:00:00Z" } ] } as any);
    fits(out, recentlyPlayedContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/me/player/recently-played");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchTracks, { query: "aquarela", market: "BR" }, searchTracksContract, "/search"],
  [createPlaylist, { name: "Focus" }, createPlaylistContract, "/me/playlists"],
  [addToPlaylist, { playlistId: "p1", uris: [ "spotify:track:t1" ] }, addToPlaylistContract, "/playlists/p1/items"],
  [recentlyPlayed, { limit: 1 }, recentlyPlayedContract, "/me/player/recently-played"],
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
    const e: any = await run(input, ctx({ connections: { spotify: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
