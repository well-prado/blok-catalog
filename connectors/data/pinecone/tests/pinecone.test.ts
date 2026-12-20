// pinecone/upsert@1 and pinecone/query@1 against the fake Pinecone index: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { API_VERSION, FAKE_KEY, startFakePinecone } from "../fake/server";
import upsertContract from "../nodes/v1/pinecone/upsert/upsert.contract.json";
import queryContract from "../nodes/v1/pinecone/query/query.contract.json";
import upsert from "../nodes/v1/pinecone/upsert/upsert";
import query from "../nodes/v1/pinecone/query/query";
import { settings, type Metadata } from "../nodes/v1/pinecone/lib/client";

const fake = startFakePinecone();
const silent = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
afterAll(() => {
  fake.stop();
  silent.stop(true);
});
beforeEach(() => {
  fake.reset();
  fake.namespaces.clear();
  settings.timeoutMs = 10_000;
});

const ctx = (conn: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:store",
  attempt: 1,
  stepStarts: 1,
  connections: { pinecone: { apiKey: FAKE_KEY, indexHost: fake.url, ...conn } },
});
const items: { id: string; vector: number[]; metadata: Metadata }[] = [
  { id: "doc-1#0", vector: [1, 0, 0], metadata: { source: "a.md", page: 1, public: true, tags: ["faq", "billing"] } },
  { id: "doc-2#0", vector: [0, 1, 0], metadata: {} },
];

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

function fits(schema: any, value: any) {
  if (schema.type === "object") {
    for (const k of Object.keys(value)) {
      if (schema.properties?.[k]) fits(schema.properties[k], value[k]);
      else expect(schema.additionalProperties).not.toBe(false);
    }
    for (const k of schema.required ?? []) expect(value).toHaveProperty(k);
  } else if (schema.type === "array") for (const v of value) fits(schema.items, v);
}

describe("pinecone/upsert@1", () => {
  test("POSTs /vectors/upsert with Api-Key and the API version; empty metadata left out", async () => {
    const out = await upsert({ items, namespace: "kb" }, ctx());
    expect(out).toEqual({ upserted: 2 });
    fits(upsertContract.output, out);
    expect(fake.requests).toHaveLength(1);
    const req = fake.requests[0]!;
    expect(req).toMatchObject({ method: "POST", path: "/vectors/upsert" });
    expect(req.headers.get("api-key")).toBe(FAKE_KEY);
    expect(req.headers.get("x-pinecone-api-version")).toBe(API_VERSION);
    expect(req.body).toEqual({
      namespace: "kb",
      vectors: [
        { id: "doc-1#0", values: [1, 0, 0], metadata: items[0]!.metadata },
        { id: "doc-2#0", values: [0, 1, 0] },
      ],
    });
  });

  test("collection (the vector/upsert@1 word) is the namespace; none is the default namespace", async () => {
    await upsert({ collection: "kb", items }, ctx());
    expect(fake.requests[0]!.body.namespace).toBe("kb");
    await upsert({ items }, ctx());
    expect(fake.requests[1]!.body).not.toHaveProperty("namespace");
    expect((await failure(upsert({ collection: "a", namespace: "b", items }, ctx()), upsertContract)).code).toBe("invalid_input");
  });

  test("idempotent by id: the same items twice leave one vector per id", async () => {
    await upsert({ items, namespace: "kb" }, ctx());
    await upsert({ items: [{ ...items[0]!, metadata: { source: "new.md" } }], namespace: "kb" }, ctx());
    expect(fake.ns("kb").size).toBe(2);
    expect(fake.ns("kb").get("doc-1#0")!.metadata).toEqual({ source: "new.md" });
  });

  test("an indexHost without a scheme is https; apiBase, when set, wins", async () => {
    fake.script({ path: "/vectors/upsert", body: { upsertedCount: 1 } });
    await upsert({ items: [items[0]!] }, ctx({ indexHost: "my-index-abc.svc.pinecone.io", apiBase: fake.url }));
    expect(fake.requests).toHaveLength(1);
    const e = await failure(upsert({ items: [items[0]!] }, ctx({ indexHost: "127.0.0.1:1" })), upsertContract);
    expect(e.code).toBe("upstream_unavailable"); // https://127.0.0.1:1: nothing there
  });

  test("no apiKey: unauthorized, nothing sent", async () => {
    expect((await failure(upsert({ items }, ctx({ apiKey: undefined })), upsertContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("no indexHost: a configuration error, nothing sent", async () => {
    const e: any = await upsert({ items }, ctx({ indexHost: undefined })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  });

  describe("refused locally (invalid_input), nothing sent", () => {
    const bad: [string, any][] = [
      ["no items", { items: [] }],
      ["an empty id", { items: [{ id: "", vector: [1, 0, 0] }] }],
      ["an id over 512 characters", { items: [{ id: "x".repeat(513), vector: [1, 0, 0] }] }],
      ["an empty vector", { items: [{ id: "a", vector: [] }] }],
      ["a non-finite number", { items: [{ id: "a", vector: [Infinity, 0, 0] }] }],
      ["a nested metadata object", { items: [{ id: "a", vector: [1, 0, 0], metadata: { a: { b: 1 } } }] }],
      ["a null metadata value", { items: [{ id: "a", vector: [1, 0, 0], metadata: { a: null } }] }],
      ["an id twice", { items: [items[0], items[0]] }],
    ];
    for (const [name, input] of bad)
      test(name, async () => {
        expect((await failure(upsert(input, ctx()), upsertContract)).code).toBe("invalid_input");
        expect(fake.requests).toHaveLength(0);
      });
  });

  describe("errors", () => {
    test("Pinecone's 400 (wrong dimension): invalid_input with Pinecone's words", async () => {
      const e = await failure(upsert({ items: [{ id: "a", vector: [1, 0] }] }, ctx()), upsertContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("does not match the dimension");
    });
    test("a wrong key: unauthorized", async () => {
      expect((await failure(upsert({ items }, ctx({ apiKey: "wrong" })), upsertContract)).code).toBe("unauthorized");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/vectors/upsert", status: 403, body: { code: 7, message: "Forbidden", details: [] } });
      expect((await failure(upsert({ items }, ctx()), upsertContract)).code).toBe("forbidden");
    });
    test("404 (no such index): not_found", async () => {
      fake.script({ path: "/vectors/upsert", status: 404, body: { code: 5, message: "Not Found", details: [] } });
      expect((await failure(upsert({ items }, ctx()), upsertContract)).code).toBe("not_found");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/vectors/upsert", status: 429, body: { code: 8, message: "Too Many Requests", details: [] } });
      expect((await failure(upsert({ items }, ctx()), upsertContract)).code).toBe("rate_limited");
    });
    test("429 for the month's write units: quota_exceeded, not retried", async () => {
      fake.script({
        path: "/vectors/upsert",
        status: 429,
        body: { error: { code: "RESOURCE_EXHAUSTED", message: "Request failed. You've reached your write unit limit for the current month." }, status: 429 },
      });
      const e = await failure(upsert({ items }, ctx()), upsertContract);
      expect(e.code).toBe("quota_exceeded");
      expect(upsertContract.retryable).not.toContain("quota_exceeded");
    });
    test("5xx and a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/vectors/upsert", status: 500, body: { code: 13, message: "Internal", details: [] } }, { path: "/vectors/upsert", drop: true, times: 2 });
      expect((await failure(upsert({ items }, ctx()), upsertContract)).code).toBe("upstream_unavailable");
      expect((await failure(upsert({ items }, ctx()), upsertContract)).code).toBe("upstream_unavailable");
    });
    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(upsert({ items }, ctx({ indexHost: "http://127.0.0.1:1" })), upsertContract)).code).toBe("upstream_unavailable");
    });
    test("no answer in time: timeout, retryable (upsert by id is idempotent)", async () => {
      settings.timeoutMs = 100;
      expect((await failure(upsert({ items }, ctx({ indexHost: `http://127.0.0.1:${silent.port}` })), upsertContract)).code).toBe("timeout");
      expect(upsertContract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
    });
  });
});

describe("pinecone/query@1", () => {
  beforeEach(async () => {
    await upsert({ namespace: "kb", items: [...items, { id: "doc-3", vector: [0.9, 0.1, 0], metadata: { source: "a.md", page: 3, tags: ["faq"] } }] }, ctx());
    fake.reset();
  });

  test("POSTs /query with metadata and without values; answers ids, scores and metadata", async () => {
    const out = await query({ namespace: "kb", vector: [1, 0, 0], topK: 2 }, ctx());
    fits(queryContract.output, out);
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/query",
      body: { namespace: "kb", vector: [1, 0, 0], topK: 2, includeMetadata: true, includeValues: false },
    });
    expect(fake.requests[0]!.headers.get("x-pinecone-api-version")).toBe(API_VERSION);
    expect(out.matches.map((m) => m.id)).toEqual(["doc-1#0", "doc-3"]);
    expect(out.matches[0]).toEqual({ id: "doc-1#0", score: 1, metadata: items[0]!.metadata });
  });

  test("a vector without metadata answers {}", async () => {
    const out = await query({ collection: "kb", vector: [0, 1, 0], topK: 1 }, ctx());
    expect(out.matches).toEqual([{ id: "doc-2#0", score: 1, metadata: {} }]);
  });

  test("an equality filter: a scalar is $eq, a list is $in", async () => {
    const out = await query({ namespace: "kb", vector: [1, 0, 0], topK: 10, filter: { source: "a.md", tags: ["billing", "x"] } }, ctx());
    expect(fake.requests[0]!.body.filter).toEqual({ source: { $eq: "a.md" }, tags: { $in: ["billing", "x"] } });
    expect(out.matches.map((m) => m.id)).toEqual(["doc-1#0"]);
  });

  describe("errors", () => {
    test("refused locally: invalid_input, nothing sent", async () => {
      for (const input of [
        { vector: [], topK: 1 },
        { vector: [1, 0, 0], topK: 0 },
        { vector: [1, 0, 0], topK: 1, filter: { a: { b: 1 } } },
        { vector: [1, 0, 0], topK: 1, filter: { a: [] } },
      ])
        expect((await failure(query(input as any, ctx()), queryContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("Pinecone's 400: invalid_input", async () => {
      expect((await failure(query({ vector: [1, 0], topK: 1 }, ctx()), queryContract)).code).toBe("invalid_input");
    });
    test("no apiKey or a wrong one: unauthorized", async () => {
      expect((await failure(query({ vector: [1, 0, 0], topK: 1 }, ctx({ apiKey: "" })), queryContract)).code).toBe("unauthorized");
      expect((await failure(query({ vector: [1, 0, 0], topK: 1 }, ctx({ apiKey: "wrong" })), queryContract)).code).toBe("unauthorized");
    });
    test("403, 404, 429: forbidden, not_found, rate_limited", async () => {
      fake.script(
        { path: "/query", status: 403, body: { code: 7, message: "Forbidden", details: [] } },
        { path: "/query", status: 404, body: { code: 5, message: "Not Found", details: [] } },
        { path: "/query", status: 429, body: { code: 8, message: "Too Many Requests", details: [] } },
      );
      for (const code of ["forbidden", "not_found", "rate_limited"])
        expect((await failure(query({ vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe(code);
    });
    test("5xx and a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/query", status: 503, body: { code: 14, message: "Unavailable", details: [] } }, { path: "/query", drop: true, times: 2 });
      expect((await failure(query({ vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("upstream_unavailable");
      expect((await failure(query({ vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("upstream_unavailable");
    });
    test("no answer in time: timeout", async () => {
      settings.timeoutMs = 100;
      expect((await failure(query({ vector: [1, 0, 0], topK: 1 }, ctx({ indexHost: `http://127.0.0.1:${silent.port}` })), queryContract)).code).toBe("timeout");
    });
  });
});
