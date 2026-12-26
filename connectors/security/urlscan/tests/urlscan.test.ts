// The urlscan nodes against the fake urlscan.io: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import scanUrl from "../nodes/v1/urlscan/scan-url/scan-url";
import scanUrlContract from "../nodes/v1/urlscan/scan-url/scan-url.contract.json";
import getResult from "../nodes/v1/urlscan/get-result/get-result";
import getResultContract from "../nodes/v1/urlscan/get-result/get-result.contract.json";
import searchScans from "../nodes/v1/urlscan/search-scans/search-scans";
import searchScansContract from "../nodes/v1/urlscan/search-scans/search-scans.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-urlscan-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { urlscan: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("urlscan/scan-url@1", () => {
  const input = { url: "https://example.com", visibility: "private" };

  test("POST /api/v1/scan: what it sends and what it answers", async () => {
    const out = await scanUrl(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "u1", resultUrl: "https://urlscan.io/result/u1/" } as any);
    fits(out, scanUrlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/scan");
    expect(req.body).toEqual({ url: "https://example.com", visibility: "private" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await scanUrl(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, scanUrlContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("urlscan/get-result@1", () => {
  const input = { id: "u1" };

  test("GET /api/v1/result/u1/: what it sends and what it answers", async () => {
    const out = await getResult(input as any, ctx());
    expect(out).toEqual({ status: "done", malicious: true, score: 100, categories: [ "phishing" ], brands: [ "acme" ], url: "https://example.com/", domain: "example.com", ip: "192.0.2.1", country: "US", title: "Example", screenshotUrl: "https://urlscan.io/screenshots/u1.png" } as any);
    fits(out, getResultContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/result/u1/");
  });

  test("404: still pending", async () => {
    fake.script({ path: "/api/v1/result/*/", status: 404, body: refusal(404, "Scan is not finished yet") });
    expect(await getResult(input, ctx())).toEqual({ status: "pending" });
  });
});

describe("urlscan/search-scans@1", () => {
  const input = { query: "domain:example.com" };

  test("GET /api/v1/search/: what it sends and what it answers", async () => {
    const out = await searchScans(input as any, ctx());
    expect(out).toEqual({ scans: [ { id: "u1", url: "https://example.com/", domain: "example.com", scannedAt: "2026-01-01T00:00:00.000Z" } ], next: "1767225600000,u1" } as any);
    fits(out, searchScansContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/search/");
    expect(Object.fromEntries(req.query)).toEqual({ q: "domain:example.com", size: "25" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [scanUrl, { url: "https://example.com", visibility: "private" }, scanUrlContract, "/api/v1/scan"],
  [getResult, { id: "u1" }, getResultContract, "/api/v1/result/u1/"],
  [searchScans, { query: "domain:example.com" }, searchScansContract, "/api/v1/search/"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a wrong key, which comes as a 400: unauthorized", async () => {
    fake.script({ path, status: 400, body: { message: "Invalid API key format", status: 400 }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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
    const e: any = await run(input, ctx({ connections: { urlscan: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
