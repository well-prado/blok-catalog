// The scrapingbee nodes against the fake ScrapingBee: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import fetchPage from "../nodes/v1/scrapingbee/fetch-page/fetch-page";
import fetchPageContract from "../nodes/v1/scrapingbee/fetch-page/fetch-page.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-scrapingbee-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { scrapingbee: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("scrapingbee/fetch-page@1", () => {
  const input = { url: "https://example.com", waitFor: "#app" };

  test("GET /: what it sends and what it answers", async () => {
    const out = await fetchPage(input as any, ctx());
    expect(out).toEqual({ status: 200, url: "https://example.com/", content: "# Hi", data: null, credits: 5 } as any);
    fits(out, fetchPageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(req.query)).toEqual({ url: "https://example.com", json_response: "true", render_js: "true", wait_for: "#app", return_page_markdown: "true" });
  });

  test("data by selectors", async () => {
    fake.script({ path: "/", body: { cost: 5, "initial-status-code": 200, "resolved-url": "https://example.com/", type: "json", body: { title: "Hi" } } });
    expect(await fetchPage({ url: "https://example.com", extractRules: { title: "h1" } }, ctx())).toMatchObject({ content: "", data: { title: "Hi" } });
    expect(JSON.parse(fake.requests[0]!.query.get("extract_rules")!)).toEqual({ title: "h1" });
  });

  test("no credits left comes as 401: quota_exceeded", async () => {
    fake.script({ path: "/", status: 401, body: { message: "Monthly API calls limit reached: 1000" } });
    expect((await failure(fetchPage(input, ctx()), fetchPageContract, conn)).code).toBe("quota_exceeded");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [fetchPage, { url: "https://example.com", waitFor: "#app" }, fetchPageContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { scrapingbee: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
