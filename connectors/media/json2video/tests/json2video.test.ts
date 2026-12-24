// The json2video nodes against the fake JSON2Video: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createMovie from "../nodes/v1/json2video/create-movie/create-movie";
import createMovieContract from "../nodes/v1/json2video/create-movie/create-movie.contract.json";
import getMovie from "../nodes/v1/json2video/get-movie/get-movie";
import getMovieContract from "../nodes/v1/json2video/get-movie/get-movie.contract.json";
import createReel from "../nodes/v1/json2video/create-reel/create-reel";
import createReelContract from "../nodes/v1/json2video/create-reel/create-reel.contract.json";
import getReel from "../nodes/v1/json2video/get-reel/get-reel";
import getReelContract from "../nodes/v1/json2video/get-reel/get-reel.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-json2video-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { json2video: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("json2video/create-movie@1", () => {
  const input = { movie: { resolution: "full-hd", scenes: [ { elements: [ { type: "text", text: "Hi" } ] } ] }, webhookUrl: "https://app.example.com/movie", data: { order: 1 } };

  test("POST /movies: what it sends and what it answers", async () => {
    const out = await createMovie(input as any, ctx());
    expect(out).toEqual({ status: "started", movieId: "JkGxEoPRF9EgRb32" } as any);
    fits(out, createMovieContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/movies");
    expect(req.body).toEqual({ resolution: "full-hd", scenes: [ { elements: [ { type: "text", text: "Hi" } ] } ], "client-data": { order: 1 }, exports: [ { destinations: [ { type: "webhook", endpoint: "https://app.example.com/movie" } ] } ] });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await createMovie(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, createMovieContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a bad key comes as a 400, and a spent plan as a 401", async () => {
    fake.script({ path: "/movies", status: 400, body: { success: false, message: "Error: Invalid API Key" } });
    expect((await failure(createMovie(input, ctx()), createMovieContract, conn)).code).toBe("unauthorized");
    fake.script({ path: "/movies", status: 401, body: { success: false, message: "You exceeded the quota of movies in your plan. Please upgrade your plan to continue." } });
    expect((await failure(createMovie(input, ctx()), createMovieContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("json2video/get-movie@1", () => {
  const input = { movieId: "JkGxEoPRF9EgRb32" };

  test("GET /movies: what it sends and what it answers", async () => {
    const out = await getMovie(input as any, ctx());
    expect(out).toEqual({ movieId: "JkGxEoPRF9EgRb32", state: "succeeded", url: "https://assets.json2video.com/a.mp4", thumbnailUrl: "https://assets.json2video.com/a.jpg", durationSeconds: 10.5, error: null, data: { order: 1 } } as any);
    fits(out, getMovieContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/movies");
    expect(Object.fromEntries(req.query)).toEqual({ project: "JkGxEoPRF9EgRb32", format: "simple" });
  });

  test("a movie nobody made comes as a 400: not_found", async () => {
    fake.script({ path: "/movies", status: 400, body: { success: false, message: "Movie JkGxEoPRF9EgRb32 not found. Check that the project ID was returned by POST /v2/movies." } });
    expect((await failure(getMovie(input, ctx()), getMovieContract, conn)).code).toBe("not_found");
  });
});

describe("json2video/create-reel@1", () => {
  const input = { idea: "Why octopuses are smart", lengthSeconds: 30, language: "en" };

  test("POST /reels: what it sends and what it answers", async () => {
    const out = await createReel(input as any, ctx());
    expect(out).toEqual({ reelId: "r_1", state: "running" } as any);
    fits(out, createReelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/reels");
    expect(req.body).toEqual({ type: "photo", idea: "Why octopuses are smart", length: 30, language: "en", client_request_id: "86dbfae4c92cd3869c30e7e9d16259184083ca5c7404c942c5e2c294db84f6c5" });
  });
});

describe("json2video/get-reel@1", () => {
  const input = { reelId: "r_1" };

  test("GET /reels/r_1: what it sends and what it answers", async () => {
    const out = await getReel(input as any, ctx());
    expect(out).toEqual({ reelId: "r_1", state: "succeeded", title: "Octopuses", url: "https://assets.json2video.com/r.mp4", error: null } as any);
    fits(out, getReelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/reels/r_1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createMovie, { movie: { resolution: "full-hd", scenes: [ { elements: [ { type: "text", text: "Hi" } ] } ] }, webhookUrl: "https://app.example.com/movie", data: { order: 1 } }, createMovieContract, "/movies"],
  [getMovie, { movieId: "JkGxEoPRF9EgRb32" }, getMovieContract, "/movies"],
  [createReel, { idea: "Why octopuses are smart", lengthSeconds: 30, language: "en" }, createReelContract, "/reels"],
  [getReel, { reelId: "r_1" }, getReelContract, "/reels/r_1"],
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
    const e: any = await run(input, ctx({ connections: { json2video: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
