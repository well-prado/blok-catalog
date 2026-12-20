// The meilisearch nodes against the fake Meilisearch: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { ENQUEUED_AT, FAKE_KEY, startFakeMeilisearch } from "../fake/server";
import indexContract from "../nodes/v1/meilisearch/index/index.contract.json";
import searchContract from "../nodes/v1/meilisearch/search/search.contract.json";
import deleteContract from "../nodes/v1/meilisearch/delete/delete.contract.json";
import index from "../nodes/v1/meilisearch/index/index";
import search from "../nodes/v1/meilisearch/search/search";
import remove from "../nodes/v1/meilisearch/delete/delete";

const fake = startFakeMeilisearch();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.indexes.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ meilisearch: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:index",
  attempt: 1,
  stepStarts: 1,
  connections: conn(),
  ...over,
});

const DOCS = [
  { id: 1, title: "Red shoes", brand: "acme", color: "red" },
  { id: 2, title: "Blue shoes", brand: "acme", color: "blue" },
  { id: 3, title: "Red hat", brand: "zeta", color: "red" },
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

describe("meilisearch/index@1", () => {
  test("adds or replaces documents with POST, bearer key, and answers the task id", async () => {
    const out = await index({ index: "products", documents: DOCS, primaryKey: "id" }, ctx());
    expect(out).toEqual({ status: "enqueued", taskId: "1", count: 3, enqueuedAt: ENQUEUED_AT });
    fitsContract(indexContract, out);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r.method).toBe("POST");
    expect(r.path).toBe("/indexes/products/documents");
    expect(r.query.get("primaryKey")).toBe("id");
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(r.body).toEqual(DOCS);
  });

  test("mode update sends PUT (a partial update keeps the other fields)", async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    await index({ index: "products", documents: [{ id: 1, color: "green" }], mode: "update" }, ctx());
    expect(fake.requests[1]!.method).toBe("PUT");
    expect(fake.requests[1]!.query.get("primaryKey")).toBeNull();
    expect(fake.indexes.get("products")!.docs.get("1")).toEqual({ id: 1, title: "Red shoes", brand: "acme", color: "green" });
  });

  test("an index uid Meilisearch would refuse is invalid_input, nothing sent", async () => {
    expect((await failure(indexContract, index({ index: "bad name!", documents: DOCS }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("meilisearch/search@1", () => {
  beforeEach(async () => void (await index({ index: "products", documents: DOCS }, ctx())));

  test("sends q, filter, limit, offset and facets; answers hits, total, facets", async () => {
    fake.reset();
    const out = await search({ index: "products", q: "shoes", filter: 'brand = "acme"', limit: 1, facets: ["color"] }, ctx());
    expect(out).toEqual({
      hits: [DOCS[0]],
      total: 2,
      cursor: "1",
      facets: [{ field: "color", values: [{ value: "red", count: 1 }, { value: "blue", count: 1 }] }],
    });
    fitsContract(searchContract, out);
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/indexes/products/search",
      body: { q: "shoes", filter: 'brand = "acme"', limit: 1, offset: 0, facets: ["color"] },
    });
  });

  test("the cursor pages on; the last page has no cursor", async () => {
    const page2 = await search({ index: "products", q: "shoes", limit: 1, cursor: "1" }, ctx());
    expect(page2).toEqual({ hits: [DOCS[1]], total: 2 });
    expect(fake.requests.at(-1)!.body).toMatchObject({ offset: 1, limit: 1 });
  });

  test("sort is passed through", async () => {
    await search({ index: "products", q: "", sort: ["id:desc"] }, ctx());
    expect(fake.requests.at(-1)!.body).toMatchObject({ sort: ["id:desc"], limit: 20 });
  });

  test("a cursor that is not an offset is invalid_input, nothing sent", async () => {
    fake.reset();
    expect((await failure(searchContract, search({ index: "products", q: "", cursor: "abc" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a filter Meilisearch cannot read is invalid_input, in its words", async () => {
    const e = await failure(searchContract, search({ index: "products", q: "", filter: "brand ~ acme" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("operation");
  });

  test("an unknown index is not_found", async () => {
    expect((await failure(searchContract, search({ index: "nope", q: "x" }, ctx()))).code).toBe("not_found");
  });
});

describe("meilisearch/delete@1", () => {
  test("deletes by ids with delete-batch and answers the task id", async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    fake.reset();
    const out = await remove({ index: "products", ids: ["1", "3"] }, ctx());
    expect(out).toEqual({ status: "enqueued", taskId: expect.stringMatching(/^[1-9]\d*$/), count: 2, enqueuedAt: ENQUEUED_AT });
    fitsContract(deleteContract, out);
    expect(fake.requests[0]).toMatchObject({ method: "POST", path: "/indexes/products/documents/delete-batch", body: ["1", "3"] });
    expect([...fake.indexes.get("products")!.docs.keys()]).toEqual(["2"]);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["index", indexContract, (c: any) => index({ index: "products", documents: DOCS }, c), "/indexes/products/documents"],
    ["search", searchContract, (c: any) => search({ index: "products", q: "x" }, c), "/indexes/products/search"],
    ["delete", deleteContract, (c: any) => remove({ index: "products", ids: ["1"] }, c), "/indexes/products/documents/delete-batch"],
  ] as const;

  for (const [name, contract, call, path] of calls) {
    describe(name, () => {
      test("no apiKey: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ apiKey: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("no apiBase: unauthorized (the connection is incomplete), nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ apiBase: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("401: unauthorized", async () => {
        fake.script({ path, status: 401, body: { message: "The Authorization header is missing.", code: "missing_authorization_header", type: "auth" } });
        expect((await failure(contract, call(ctx()))).code).toBe("unauthorized");
      });
      test("a wrong key (403 invalid_api_key): forbidden, and the message does not carry the key", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ apiKey: "wrong-key-123" }) })));
        expect(e).toMatchObject({ code: "forbidden", message: "The provided API key is invalid." });
        expect(e.message).not.toContain("wrong-key-123");
      });
      test("404 (a wrong apiBase path, an unknown index): not_found", async () => {
        fake.script({ path, status: 404, body: { message: "Index `products` not found.", code: "index_not_found", type: "invalid_request" } });
        expect((await failure(contract, call(ctx()))).code).toBe("not_found");
      });
      test("409 is no declared code of its own: invalid_input", async () => {
        fake.script({ path, status: 409, body: { message: "conflict" } });
        expect((await failure(contract, call(ctx()))).code).toBe("invalid_input");
      });
      test("429: rate_limited", async () => {
        fake.script({ path, status: 429, body: { message: "Too many requests", code: "too_many_requests", type: "system" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("a 5xx: upstream_unavailable", async () => {
        fake.script({ path, status: 503 });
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
