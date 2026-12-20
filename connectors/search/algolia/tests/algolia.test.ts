// The algolia nodes against the fake Algolia: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_APP_ID, FAKE_KEY, startFakeAlgolia } from "../fake/server";
import indexContract from "../nodes/v1/algolia/index/index.contract.json";
import searchContract from "../nodes/v1/algolia/search/search.contract.json";
import deleteContract from "../nodes/v1/algolia/delete/delete.contract.json";
import index from "../nodes/v1/algolia/index/index";
import search from "../nodes/v1/algolia/search/search";
import remove from "../nodes/v1/algolia/delete/delete";

const fake = startFakeAlgolia();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.indexes.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ algolia: { appId: FAKE_APP_ID, apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:index", attempt: 1, stepStarts: 1, connections: conn(), ...over });

const DOCS = [
  { objectID: "1", title: "Red shoes", brand: "acme" },
  { objectID: "2", title: "Blue shoes", brand: "acme" },
  { objectID: "3", title: "Red hat", brand: "zeta" },
];

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

function fitsContract(contract: any, out: any) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("every contract implements its search family interface and lists rate_limited/upstream_unavailable as retryable", () => {
  expect(indexContract.implements).toBe("search/index@1");
  expect(searchContract.implements).toBe("search/query@1");
  expect(deleteContract.implements).toBe("search/delete@1");
  for (const c of [indexContract, searchContract, deleteContract]) {
    expect(c.retryable).toContain("rate_limited");
    expect(c.retryable).toContain("upstream_unavailable");
    for (const r of c.retryable) expect(c.errors).toContain(r);
  }
});

describe("algolia/index@1", () => {
  test("saves objects with one batch of updateObject, both auth headers; answers the task id", async () => {
    const out = await index({ index: "products", documents: DOCS }, ctx());
    expect(out).toEqual({ status: "enqueued", taskId: expect.stringMatching(/^\d+$/), count: 3 });
    fitsContract(indexContract, out);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/1/indexes/products/batch" });
    expect(r.headers.get("x-algolia-application-id")).toBe(FAKE_APP_ID);
    expect(r.headers.get("x-algolia-api-key")).toBe(FAKE_KEY);
    expect(r.body).toEqual({ requests: DOCS.map((body) => ({ action: "updateObject", body })) });
  });

  test("a document without objectID takes it from idField (default id), as a string", async () => {
    await index({ index: "products", documents: [{ id: 7, title: "Seven" }] }, ctx());
    await index({ index: "products", documents: [{ sku: "A-1", title: "A" }], idField: "sku" }, ctx());
    expect(fake.indexes.get("products")!.get("7")).toEqual({ objectID: "7", id: 7, title: "Seven" });
    expect(fake.indexes.get("products")!.get("A-1")).toEqual({ objectID: "A-1", sku: "A-1", title: "A" });
  });

  test("a document with no id at all is invalid_input, nothing sent", async () => {
    expect((await failure(indexContract, index({ index: "products", documents: [{ title: "x" }] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an index name is sent encoded", async () => {
    await index({ index: "prod/en us", documents: DOCS }, ctx());
    expect(fake.requests[0]!.path).toBe("/1/indexes/prod%2Fen%20us/batch");
  });

  test("a 403 about the record quota: quota_exceeded", async () => {
    fake.script({ path: "/1/indexes/*/batch", status: 403, body: { message: "Record quota exceeded, change plan or delete records.", status: 403 } });
    expect((await failure(indexContract, index({ index: "products", documents: DOCS }, ctx()))).code).toBe("quota_exceeded");
  });
});

describe("algolia/search@1", () => {
  beforeEach(async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    fake.reset();
  });

  test("sends query, filters, hitsPerPage, page and facets; answers hits without Algolia's extras, total, facets", async () => {
    const out = await search({ index: "products", q: "shoes", filter: "brand:acme", limit: 1, facets: ["brand"] }, ctx());
    expect(out).toEqual({ hits: [DOCS[0]], total: 2, cursor: "1", facets: [{ field: "brand", values: [{ value: "acme", count: 2 }] }] });
    fitsContract(searchContract, out);
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/1/indexes/products/query",
      body: { query: "shoes", filters: "brand:acme", hitsPerPage: 1, page: 0, facets: ["brand"] },
    });
  });

  test("the cursor is the next page; the last page has no cursor", async () => {
    const out = await search({ index: "products", q: "shoes", limit: 1, cursor: "1" }, ctx());
    expect(out).toEqual({ hits: [DOCS[1]], total: 2 });
    expect(fake.requests[0]!.body).toMatchObject({ page: 1, hitsPerPage: 1 });
  });

  test("a bad cursor is invalid_input, nothing sent", async () => {
    expect((await failure(searchContract, search({ index: "products", q: "", cursor: "next" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("filters Algolia cannot parse: invalid_input, in its words", async () => {
    const e = await failure(searchContract, search({ index: "products", q: "", filter: "brand = acme" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("filters");
  });

  test("an unknown index: not_found", async () => {
    expect((await failure(searchContract, search({ index: "nope", q: "x" }, ctx()))).code).toBe("not_found");
  });
});

describe("algolia/delete@1", () => {
  test("deletes with one batch of deleteObject; answers the task id", async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    fake.reset();
    const out = await remove({ index: "products", ids: ["1", "3"] }, ctx());
    expect(out).toEqual({ status: "enqueued", taskId: expect.stringMatching(/^\d+$/), count: 2 });
    fitsContract(deleteContract, out);
    expect(fake.requests[0]).toMatchObject({
      path: "/1/indexes/products/batch",
      body: { requests: [{ action: "deleteObject", body: { objectID: "1" } }, { action: "deleteObject", body: { objectID: "3" } }] },
    });
    expect([...fake.indexes.get("products")!.keys()]).toEqual(["2"]);
  });
});

describe("hosts", () => {
  test("without apiBase, writes go to {appId}.algolia.net and searches to {appId}-dsn.algolia.net", async () => {
    const seen: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      seen.push(String(url));
      return Response.json({ taskID: 1, objectIDs: ["1"], hits: [], nbHits: 0, page: 0, nbPages: 0 });
    }) as any;
    try {
      const c = ctx({ connections: conn({ apiBase: undefined }) });
      await index({ index: "products", documents: DOCS }, c);
      await search({ index: "products", q: "x" }, c);
    } finally {
      globalThis.fetch = real;
    }
    expect(seen).toEqual([`https://${FAKE_APP_ID}.algolia.net/1/indexes/products/batch`, `https://${FAKE_APP_ID}-dsn.algolia.net/1/indexes/products/query`]);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["index", indexContract, (c: any) => index({ index: "products", documents: DOCS }, c), "/1/indexes/products/batch"],
    ["search", searchContract, (c: any) => search({ index: "products", q: "x" }, c), "/1/indexes/products/query"],
    ["delete", deleteContract, (c: any) => remove({ index: "products", ids: ["1"] }, c), "/1/indexes/products/batch"],
  ] as const;

  for (const [name, contract, call, path] of calls) {
    describe(name, () => {
      test("no apiKey: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ apiKey: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("no appId: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ appId: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("a wrong key (403 Invalid Application-ID or API key): forbidden, and the message does not carry the key", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ apiKey: "wrong-key-123" }) })));
        expect(e).toMatchObject({ code: "forbidden", message: "Invalid Application-ID or API key" });
        expect(e.message).not.toContain("wrong-key-123");
      });
      test("401: unauthorized", async () => {
        fake.script({ path, status: 401, body: { message: "Unauthorized", status: 401 } });
        expect((await failure(contract, call(ctx()))).code).toBe("unauthorized");
      });
      test("404: not_found", async () => {
        fake.script({ path, status: 404, body: { message: "Index does not exist", status: 404 } });
        expect((await failure(contract, call(ctx()))).code).toBe("not_found");
      });
      test("a 403 about a quota: quota_exceeded", async () => {
        fake.script({ path, status: 403, body: { message: "Operations quota exceeded, change plan.", status: 403 } });
        expect((await failure(contract, call(ctx()))).code).toBe("quota_exceeded");
      });
      test("429: rate_limited", async () => {
        fake.script({ path, status: 429, body: { message: "Too many requests", status: 429 } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("a 5xx: upstream_unavailable", async () => {
        fake.script({ path, status: 500, body: { message: "Internal error", status: 500 } });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path, drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("nothing listening: upstream_unavailable", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
      });
      test("no answer in time: timeout", async () => {
        const real = globalThis.fetch;
        globalThis.fetch = (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as any;
        try {
          expect((await failure(contract, call(ctx()))).code).toBe("timeout");
        } finally {
          globalThis.fetch = real;
        }
      });
    });
  }
});
