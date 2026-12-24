// The firecrawl nodes against the fake Firecrawl: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import scrapePage from "../nodes/v1/firecrawl/scrape-page/scrape-page";
import scrapePageContract from "../nodes/v1/firecrawl/scrape-page/scrape-page.contract.json";
import search from "../nodes/v1/firecrawl/search/search";
import searchContract from "../nodes/v1/firecrawl/search/search.contract.json";
import mapSite from "../nodes/v1/firecrawl/map-site/map-site";
import mapSiteContract from "../nodes/v1/firecrawl/map-site/map-site.contract.json";
import startCrawl from "../nodes/v1/firecrawl/start-crawl/start-crawl";
import startCrawlContract from "../nodes/v1/firecrawl/start-crawl/start-crawl.contract.json";
import getCrawl from "../nodes/v1/firecrawl/get-crawl/get-crawl";
import getCrawlContract from "../nodes/v1/firecrawl/get-crawl/get-crawl.contract.json";
import verifyWebhook from "../nodes/v1/firecrawl/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/firecrawl/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-firecrawl-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { firecrawl: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("firecrawl/scrape-page@1", () => {
  const input = { url: "https://example.com", maxAgeSeconds: 0 };

  test("POST /scrape: what it sends and what it answers", async () => {
    const out = await scrapePage(input as any, ctx());
    expect(out).toEqual({ url: "https://example.com/", status: 200, title: "Hi", markdown: "# Hi" } as any);
    fits(out, scrapePageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/scrape");
    expect(req.body).toEqual({ url: "https://example.com", onlyMainContent: true, formats: [ "markdown" ], maxAge: 0 });
  });

  test("data by a schema, and the links", async () => {
    const schema = { type: "object", properties: { price: { type: "number" } } };
    const out = await scrapePage({ url: "https://example.com", links: true, extract: { prompt: "the price", schema } }, ctx());
    expect(out).toMatchObject({ links: ["https://a"], data: { price: 5 } });
    expect(fake.requests[0]!.body.formats).toEqual(["markdown", "links", { type: "json", prompt: "the price", schema }]);
  });
});

describe("firecrawl/search@1", () => {
  const input = { query: "blok", limit: 5, since: "week" };

  test("POST /search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://example.com", snippet: "Text", markdown: "# Hi" } ] } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/search");
    expect(req.body).toEqual({ query: "blok", limit: 5, sources: [ { type: "web" } ], tbs: "qdr:w" });
  });
});

describe("firecrawl/map-site@1", () => {
  const input = { url: "https://example.com", limit: 100 };

  test("POST /map: what it sends and what it answers", async () => {
    const out = await mapSite(input as any, ctx());
    expect(out).toEqual({ links: [ { url: "https://example.com/a", title: "A", description: null } ] } as any);
    fits(out, mapSiteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/map");
    expect(req.body).toEqual({ url: "https://example.com", limit: 100 });
  });
});

describe("firecrawl/start-crawl@1", () => {
  const input = { url: "https://example.com", limit: 20, includePaths: [ "^/blog/.*" ] };

  test("POST /crawl: what it sends and what it answers", async () => {
    const out = await startCrawl(input as any, ctx());
    expect(out).toEqual({ status: "started", crawlId: "c1" } as any);
    fits(out, startCrawlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crawl");
    expect(req.body).toEqual({ url: "https://example.com", limit: 20, includePaths: [ "^/blog/.*" ], scrapeOptions: { formats: [ "markdown" ] } });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startCrawl(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startCrawlContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("firecrawl/get-crawl@1", () => {
  const input = { crawlId: "c1", cursor: "10" };

  test("GET /crawl/c1: what it sends and what it answers", async () => {
    const out = await getCrawl(input as any, ctx());
    expect(out).toEqual({ state: "running", done: 2, total: 3, pages: [ { url: "https://example.com/", title: "Hi", markdown: "# Hi" } ], cursor: "20" } as any);
    fits(out, getCrawlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/crawl/c1");
    expect(Object.fromEntries(req.query)).toEqual({ skip: "10" });
  });
});

describe("firecrawl/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { firecrawl: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=8a89728d9e8cf268033c836aa922cd8fbc19c6ac6caf107fa30e3a8a810bb96b","body":"{\"success\":true,\"type\":\"crawl.page\",\"id\":\"c1\",\"data\":[{\"markdown\":\"# Hi\",\"metadata\":{\"title\":\"Hi\",\"url\":\"https://example.com/\"}}]}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"crawl.page","crawlId":"c1","pages":[{"url":"https://example.com/","title":"Hi","markdown":"# Hi"}],"error":null,"event":{"success":true,"type":"crawl.page","id":"c1","data":[{"markdown":"# Hi","metadata":{"title":"Hi","url":"https://example.com/"}}]}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [scrapePage, { url: "https://example.com", maxAgeSeconds: 0 }, scrapePageContract, "/scrape"],
  [search, { query: "blok", limit: 5, since: "week" }, searchContract, "/search"],
  [mapSite, { url: "https://example.com", limit: 100 }, mapSiteContract, "/map"],
  [startCrawl, { url: "https://example.com", limit: 20, includePaths: [ "^/blog/.*" ] }, startCrawlContract, "/crawl"],
  [getCrawl, { crawlId: "c1", cursor: "10" }, getCrawlContract, "/crawl/c1"],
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
    const e: any = await run(input, ctx({ connections: { firecrawl: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
