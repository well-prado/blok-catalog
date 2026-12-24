// The yourls nodes against the fake YOURLS: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import shorten from "../nodes/v1/yourls/shorten/shorten";
import shortenContract from "../nodes/v1/yourls/shorten/shorten.contract.json";
import expand from "../nodes/v1/yourls/expand/expand";
import expandContract from "../nodes/v1/yourls/expand/expand.contract.json";
import getClicks from "../nodes/v1/yourls/get-clicks/get-clicks";
import getClicksContract from "../nodes/v1/yourls/get-clicks/get-clicks.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { signature: "fake-yourls-signature" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { yourls: { ...conn, url: fake.url } },
  ...over,
});

describe("yourls/shorten@1", () => {
  const input = { url: "https://example.com/a", keyword: "ozh" };

  test("POST /yourls-api.php: what it sends and what it answers", async () => {
    const out = await shorten(input as any, ctx());
    expect(out).toEqual({ shortUrl: "https://sho.rt/ozh", keyword: "ozh", existed: false } as any);
    fits(out, shortenContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/yourls-api.php");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ action: "shorturl", url: "https://example.com/a", keyword: "ozh", signature: "fake-yourls-signature", format: "json" });
  });

  test("an address it already has: the link it has", async () => {
    fake.script({ path: "/yourls-api.php", body: { status: "fail", code: "error:url", message: "already exists", shorturl: "https://sho.rt/old", statusCode: "409" } });
    expect(await shorten(input as any, ctx())).toEqual({ shortUrl: "https://sho.rt/old", keyword: "old", existed: true });
  });

  test("a refusal with HTTP 200: its own code", async () => {
    fake.script({ path: "/yourls-api.php", body: { status: "fail", code: "error:keyword", message: "keyword taken", statusCode: "400" } });
    expect((await failure(shorten(input as any, ctx()), shortenContract, conn)).code).toBe("invalid_input");
  });
});

describe("yourls/expand@1", () => {
  const input = { shortUrl: "ozh" };

  test("POST /yourls-api.php: what it sends and what it answers", async () => {
    const out = await expand(input as any, ctx());
    expect(out).toEqual({ url: "https://example.com/a", title: "A" } as any);
    fits(out, expandContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/yourls-api.php");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ action: "expand", shorturl: "ozh", signature: "fake-yourls-signature", format: "json" });
  });
});

describe("yourls/get-clicks@1", () => {
  const input = { shortUrl: "ozh" };

  test("POST /yourls-api.php: what it sends and what it answers", async () => {
    const out = await getClicks(input as any, ctx());
    expect(out).toEqual({ url: "https://example.com/a", title: "A", clicks: 12 } as any);
    fits(out, getClicksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/yourls-api.php");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ action: "url-stats", shorturl: "ozh", signature: "fake-yourls-signature", format: "json" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [shorten, { url: "https://example.com/a", keyword: "ozh" }, shortenContract, "/yourls-api.php"],
  [expand, { shortUrl: "ozh" }, expandContract, "/yourls-api.php"],
  [getClicks, { shortUrl: "ozh" }, getClicksContract, "/yourls-api.php"],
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
    const e: any = await run(input, ctx({ connections: { yourls: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
