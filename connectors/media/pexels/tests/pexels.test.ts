// The pexels nodes against the fake Pexels: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchPhotos from "../nodes/v1/pexels/search-photos/search-photos";
import searchPhotosContract from "../nodes/v1/pexels/search-photos/search-photos.contract.json";
import listCurated from "../nodes/v1/pexels/list-curated/list-curated";
import listCuratedContract from "../nodes/v1/pexels/list-curated/list-curated.contract.json";
import searchVideos from "../nodes/v1/pexels/search-videos/search-videos";
import searchVideosContract from "../nodes/v1/pexels/search-videos/search-videos.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-pexels-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { pexels: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("pexels/search-photos@1", () => {
  const input = { query: "cat", orientation: "portrait", limit: 5 };

  test("GET /v1/search: what it sends and what it answers", async () => {
    const out = await searchPhotos(input as any, ctx());
    expect(out).toEqual({ photos: [ { id: 1, url: "https://www.pexels.com/photo/1/", alt: "A cat", photographer: "Ana", photographerUrl: "https://www.pexels.com/@ana", width: 4000, height: 3000, originalUrl: "https://images.pexels.com/1.jpeg", largeUrl: "https://images.pexels.com/1-l.jpeg", mediumUrl: "https://images.pexels.com/1-m.jpeg", portraitUrl: "https://images.pexels.com/1-p.jpeg", landscapeUrl: "https://images.pexels.com/1-w.jpeg" } ], total: 100, more: true } as any);
    fits(out, searchPhotosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/search");
    expect(Object.fromEntries(req.query)).toEqual({ query: "cat", orientation: "portrait", per_page: "5" });
  });
});

describe("pexels/list-curated@1", () => {
  const input = { limit: 1 };

  test("GET /v1/curated: what it sends and what it answers", async () => {
    const out = await listCurated(input as any, ctx());
    expect(out).toEqual({ photos: [ { id: 1, url: "https://www.pexels.com/photo/1/", alt: "A cat", photographer: "Ana", photographerUrl: "https://www.pexels.com/@ana", width: 4000, height: 3000, originalUrl: "https://images.pexels.com/1.jpeg", largeUrl: "https://images.pexels.com/1-l.jpeg", mediumUrl: "https://images.pexels.com/1-m.jpeg", portraitUrl: "https://images.pexels.com/1-p.jpeg", landscapeUrl: "https://images.pexels.com/1-w.jpeg" } ], more: false } as any);
    fits(out, listCuratedContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/curated");
    expect(Object.fromEntries(req.query)).toEqual({ per_page: "1" });
  });
});

describe("pexels/search-videos@1", () => {
  const input = { query: "cat", orientation: "portrait", limit: 1 };

  test("GET /videos/search: what it sends and what it answers", async () => {
    const out = await searchVideos(input as any, ctx());
    expect(out).toEqual({ videos: [ { id: 2, url: "https://www.pexels.com/video/2/", author: "Bia", authorUrl: "https://www.pexels.com/@bia", durationSeconds: 8, width: 1080, height: 1920, imageUrl: "https://images.pexels.com/2.jpeg", files: [ { url: "https://videos.pexels.com/h.mp4", quality: "hd", type: "video/mp4", width: 1080, height: 1920 }, { url: "https://videos.pexels.com/s.mp4", quality: "sd", type: "video/mp4", width: 540, height: 960 } ] } ], total: 9, more: true } as any);
    fits(out, searchVideosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/videos/search");
    expect(Object.fromEntries(req.query)).toEqual({ query: "cat", orientation: "portrait", per_page: "1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchPhotos, { query: "cat", orientation: "portrait", limit: 5 }, searchPhotosContract, "/v1/search"],
  [listCurated, { limit: 1 }, listCuratedContract, "/v1/curated"],
  [searchVideos, { query: "cat", orientation: "portrait", limit: 1 }, searchVideosContract, "/videos/search"],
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
    const e: any = await run(input, ctx({ connections: { pexels: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
