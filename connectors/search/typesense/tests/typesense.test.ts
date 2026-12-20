// The typesense nodes against the fake Typesense: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeTypesense } from "../fake/server";
import indexContract from "../nodes/v1/typesense/index/index.contract.json";
import searchContract from "../nodes/v1/typesense/search/search.contract.json";
import deleteContract from "../nodes/v1/typesense/delete/delete.contract.json";
import index from "../nodes/v1/typesense/index/index";
import search from "../nodes/v1/typesense/search/search";
import remove from "../nodes/v1/typesense/delete/delete";

const fake = startFakeTypesense();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.docs.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ typesense: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:index", attempt: 1, stepStarts: 1, connections: conn(), ...over });

const DOCS = [
  { id: "1", title: "Red shoes", brand: "acme" },
  { id: "2", title: "Blue shoes", brand: "acme" },
  { id: "3", title: "Red hat", brand: "zeta" },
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

describe("typesense/index@1", () => {
  test("imports JSONL with action upsert and the key header; answers the count", async () => {
    const out = await index({ index: "products", documents: DOCS }, ctx());
    expect(out).toEqual({ status: "indexed", count: 3, failed: [] });
    fitsContract(indexContract, out);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r.method).toBe("POST");
    expect(r.path).toBe("/collections/products/documents/import");
    expect(r.query.get("action")).toBe("upsert");
    expect(r.headers.get("x-typesense-api-key")).toBe(FAKE_KEY);
    expect(r.headers.get("content-type")).toStartWith("text/plain");
    expect(r.body).toBe(DOCS.map((d) => JSON.stringify(d)).join("\n"));
  });

  test("a numeric id is sent as the string Typesense requires", async () => {
    await index({ index: "products", documents: [{ id: 7, title: "Seven" }] }, ctx());
    expect(fake.docs.get("7")).toEqual({ id: "7", title: "Seven" });
  });

  test("documents Typesense refuses come back in failed, by position, the rest are indexed", async () => {
    const out = await index({ index: "products", documents: [DOCS[0]!, { id: "9", name: "no title" }] }, ctx());
    expect(out).toEqual({
      status: "indexed",
      count: 1,
      failed: [{ position: 1, error: "Field `title` has been declared in the schema, but is not found in the document." }],
    });
  });

  test("when every document is refused: invalid_input, in Typesense's words", async () => {
    const e = await failure(indexContract, index({ index: "products", documents: [{ id: "9" }] }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input" });
    expect(e.message).toContain("title");
  });

  test("action update is passed through", async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    await index({ index: "products", documents: [{ id: "1", title: "Red shoes", brand: "omega" }], action: "update" }, ctx());
    expect(fake.requests[1]!.query.get("action")).toBe("update");
    expect(fake.docs.get("1")!.brand).toBe("omega");
  });

  test("an unknown collection: not_found", async () => {
    expect((await failure(indexContract, index({ index: "nope", documents: DOCS }, ctx()))).code).toBe("not_found");
  });
});

describe("typesense/search@1", () => {
  beforeEach(async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    fake.reset();
  });

  test("sends q, query_by, filter_by, per_page, page, facet_by and sort_by; answers documents, total, facets", async () => {
    const out = await search(
      { index: "products", q: "shoes", queryBy: "title", filter: "brand:=acme", limit: 1, facets: ["brand"], sort: "id:asc" },
      ctx(),
    );
    expect(out).toEqual({ hits: [DOCS[0]], total: 2, cursor: "2", facets: [{ field: "brand", values: [{ value: "acme", count: 2 }] }] });
    fitsContract(searchContract, out);
    const r = fake.requests[0]!;
    expect(r.method).toBe("GET");
    expect(r.path).toBe("/collections/products/documents/search");
    expect(Object.fromEntries(r.query)).toEqual({
      q: "shoes",
      query_by: "title",
      filter_by: "brand:=acme",
      per_page: "1",
      page: "1",
      facet_by: "brand",
      sort_by: "id:asc",
    });
  });

  test("the cursor is the next page; the last page has no cursor", async () => {
    const out = await search({ index: "products", q: "shoes", queryBy: "title", limit: 1, cursor: "2" }, ctx());
    expect(out).toEqual({ hits: [DOCS[1]], total: 2 });
    expect(fake.requests[0]!.query.get("page")).toBe("2");
  });

  test("an empty q is sent as * (every document)", async () => {
    const out = await search({ index: "products", q: "", queryBy: "title" }, ctx());
    expect(out.total).toBe(3);
    expect(fake.requests[0]!.query.get("q")).toBe("*");
  });

  test("a query without queryBy is invalid_input, nothing sent", async () => {
    expect((await failure(searchContract, search({ index: "products", q: "shoes" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a bad cursor is invalid_input, nothing sent", async () => {
    expect((await failure(searchContract, search({ index: "products", q: "*", queryBy: "title", cursor: "0" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a filter Typesense cannot parse is invalid_input", async () => {
    const e = await failure(searchContract, search({ index: "products", q: "*", queryBy: "title", filter: "brand ~ acme" }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "Could not parse the filter query." });
  });

  test("an unknown collection: not_found", async () => {
    expect((await failure(searchContract, search({ index: "nope", q: "*", queryBy: "title" }, ctx()))).code).toBe("not_found");
  });
});

describe("typesense/delete@1", () => {
  test("deletes by filter_by id:[...] with backticked ids; answers how many went", async () => {
    await index({ index: "products", documents: DOCS }, ctx());
    fake.reset();
    const out = await remove({ index: "products", ids: ["1", "3", "404"] }, ctx());
    expect(out).toEqual({ status: "deleted", count: 2 });
    fitsContract(deleteContract, out);
    expect(fake.requests[0]).toMatchObject({ method: "DELETE", path: "/collections/products/documents" });
    expect(fake.requests[0]!.query.get("filter_by")).toBe("id:[`1`,`3`,`404`]");
    expect([...fake.docs.keys()]).toEqual(["2"]);
  });

  test("an id holding a backtick is invalid_input, nothing sent", async () => {
    expect((await failure(deleteContract, remove({ index: "products", ids: ["a`b"] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["index", indexContract, (c: any) => index({ index: "products", documents: DOCS }, c), "/collections/products/documents/import"],
    ["search", searchContract, (c: any) => search({ index: "products", q: "*", queryBy: "title" }, c), "/collections/products/documents/search"],
    ["delete", deleteContract, (c: any) => remove({ index: "products", ids: ["1"] }, c), "/collections/products/documents"],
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
      test("a wrong key (401): unauthorized, and the message does not carry the key", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ apiKey: "wrong-key-123" }) })));
        expect(e.code).toBe("unauthorized");
        expect(e.message).not.toContain("wrong-key-123");
      });
      test("403: forbidden", async () => {
        fake.script({ path, status: 403, body: { message: "Forbidden" } });
        expect((await failure(contract, call(ctx()))).code).toBe("forbidden");
      });
      test("409 is no declared code of its own: invalid_input", async () => {
        fake.script({ path, status: 409, body: { message: "conflict" } });
        expect((await failure(contract, call(ctx()))).code).toBe("invalid_input");
      });
      test("429: rate_limited", async () => {
        fake.script({ path, status: 429, body: { message: "Rate limit exceeded or blocked" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("503 (not ready or lagging): upstream_unavailable", async () => {
        fake.script({ path, status: 503, body: { message: "Not Ready or Lagging" } });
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
