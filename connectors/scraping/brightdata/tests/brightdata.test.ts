// The brightdata nodes against the fake Bright Data: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import fetchPage from "../nodes/v1/brightdata/fetch-page/fetch-page";
import fetchPageContract from "../nodes/v1/brightdata/fetch-page/fetch-page.contract.json";
import search from "../nodes/v1/brightdata/search/search";
import searchContract from "../nodes/v1/brightdata/search/search.contract.json";
import startCollection from "../nodes/v1/brightdata/start-collection/start-collection";
import startCollectionContract from "../nodes/v1/brightdata/start-collection/start-collection.contract.json";
import getCollection from "../nodes/v1/brightdata/get-collection/get-collection";
import getCollectionContract from "../nodes/v1/brightdata/get-collection/get-collection.contract.json";
import listRecords from "../nodes/v1/brightdata/list-records/list-records";
import listRecordsContract from "../nodes/v1/brightdata/list-records/list-records.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-brightdata-apikey", unlockerZone: "unlocker1", serpZone: "serp1" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { brightdata: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("brightdata/fetch-page@1", () => {
  const input = { url: "https://example.com", country: "br" };

  test("POST /request: what it sends and what it answers", async () => {
    const out = await fetchPage(input as any, ctx({ connections: { brightdata: { ...conn, ...{ unlockerZone: "unlocker1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ status: 200, content: "# Hi" } as any);
    fits(out, fetchPageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/request");
    expect(req.body).toEqual({ zone: "unlocker1", url: "https://example.com", format: "json", country: "br", data_format: "markdown" });
  });

  test("a page it could not open, told in a header of a 200: provider_rejected; one worth another try: upstream_unavailable", async () => {
    const fails = async (code: string) => {
      fake.script({ path: "/request", headers: { "x-brd-error-code": code, "x-brd-error": "Request failed" }, body: { status_code: 502, body: "" } });
      return (await failure(fetchPage(input, ctx()), fetchPageContract, conn)).code;
    };
    expect(await fails("ub_bad_endpoint_robots")).toBe("provider_rejected");
    expect(await fails("reject_block")).toBe("upstream_unavailable");
  });
});

describe("brightdata/search@1", () => {
  const input = { query: "blok & co", country: "br" };

  test("a Google search through the SERP zone", async () => {
    const out = await search(input as any, ctx({ connections: { brightdata: { ...conn, ...{ serpZone: "serp1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://example.com", snippet: "Text", position: 1 } ], raw: { organic: [ { link: "https://example.com", title: "Hi", description: "Text", rank: 1 } ] } } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/request");
    expect(req.body).toEqual({ zone: "serp1", url: "https://www.google.com/search?q=blok+%26+co&gl=br&brd_json=1", format: "raw" });
  });
});

describe("brightdata/start-collection@1", () => {
  const input = { datasetId: "gd_x", inputs: [ { url: "https://www.linkedin.com/in/ada" } ], limitPerInput: 10, webhookUrl: "https://app.example.com/rows" };

  test("POST /datasets/v3/trigger: what it sends and what it answers", async () => {
    const out = await startCollection(input as any, ctx());
    expect(out).toEqual({ status: "started", collectionId: "s_1" } as any);
    fits(out, startCollectionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/datasets/v3/trigger");
    expect(Object.fromEntries(req.query)).toEqual({ dataset_id: "gd_x", include_errors: "true", endpoint: "https://app.example.com/rows", format: "json", uncompressed_webhook: "true" });
    expect(req.body).toEqual({ input: [ { url: "https://www.linkedin.com/in/ada" } ], limit_per_input: 10 });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startCollection(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startCollectionContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("brightdata/get-collection@1", () => {
  const input = { collectionId: "s_1" };

  test("GET /datasets/v3/progress/s_1: what it sends and what it answers", async () => {
    const out = await getCollection(input as any, ctx());
    expect(out).toEqual({ state: "running", error: null } as any);
    fits(out, getCollectionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/datasets/v3/progress/s_1");
  });
});

describe("brightdata/list-records@1", () => {
  const input = { collectionId: "s_1" };

  test("GET /datasets/v3/snapshot/s_1: what it sends and what it answers", async () => {
    const out = await listRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { name: "Ada" } ], more: false } as any);
    fits(out, listRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/datasets/v3/snapshot/s_1");
    expect(Object.fromEntries(req.query)).toEqual({ format: "json", batch_size: "1000", part: "1" });
  });

  test("not ready yet: conflict", async () => {
    fake.script({ path: "/datasets/v3/snapshot/s_1", status: 202, body: { status: "running", message: "Snapshot is not ready yet, try again in 30s" } });
    const e = await failure(listRecords(input, ctx()), listRecordsContract, conn);
    expect([e.code, e.message]).toEqual(["conflict", "Snapshot is not ready yet, try again in 30s"]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [fetchPage, { url: "https://example.com", country: "br" }, fetchPageContract, "/request"],
  [search, { query: "blok & co", country: "br" }, searchContract, "/request"],
  [startCollection, { datasetId: "gd_x", inputs: [ { url: "https://www.linkedin.com/in/ada" } ], limitPerInput: 10, webhookUrl: "https://app.example.com/rows" }, startCollectionContract, "/datasets/v3/trigger"],
  [getCollection, { collectionId: "s_1" }, getCollectionContract, "/datasets/v3/progress/s_1"],
  [listRecords, { collectionId: "s_1" }, listRecordsContract, "/datasets/v3/snapshot/s_1"],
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
    const e: any = await run(input, ctx({ connections: { brightdata: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
