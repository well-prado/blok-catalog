// qdrant/upsert@1 and qdrant/query@1 against the fake Qdrant REST API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { COLLECTION, FAKE_KEY, startFakeQdrant } from "../fake/server";
import upsertContract from "../nodes/v1/qdrant/upsert/upsert.contract.json";
import queryContract from "../nodes/v1/qdrant/query/query.contract.json";
import upsert from "../nodes/v1/qdrant/upsert/upsert";
import query from "../nodes/v1/qdrant/query/query";
import { pointId, settings } from "../nodes/v1/qdrant/lib/client";

const fake = startFakeQdrant();
// Accepts the connection and never answers: the node's own timeout must fire.
const silent = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
afterAll(() => {
  fake.stop();
  silent.stop(true);
});
beforeEach(() => {
  fake.reset();
  fake.points.clear();
  settings.timeoutMs = 10_000;
});

const ctx = (conn: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:store",
  attempt: 1,
  stepStarts: 1,
  connections: { qdrant: { apiBase: fake.url, apiKey: FAKE_KEY, ...conn } },
});
const UUID = "43cf51e2-8777-4f52-bc74-c2cbde0c8b04";
const items = [
  { id: "doc-1#0", vector: [1, 0, 0], metadata: { source: "a.md", page: 1, public: true, tags: ["faq", "billing"] } },
  { id: UUID, vector: [0, 1, 0], metadata: { source: "b.md", page: 2.5, public: false, tags: [] } },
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
      else expect(schema.additionalProperties).not.toBe(false); // only metadata takes keys it does not name
    }
    for (const k of schema.required ?? []) expect(value).toHaveProperty(k);
  } else if (schema.type === "array") for (const v of value) fits(schema.items, v);
}

describe("qdrant/upsert@1", () => {
  test("PUTs the points with wait=true and the api-key header, ids as UUIDs, the string id kept in the payload", async () => {
    const out = await upsert({ collection: COLLECTION, items }, ctx());
    expect(out).toEqual({ upserted: 2 });
    fits(upsertContract.output, out);
    expect(fake.requests).toHaveLength(1);
    const req = fake.requests[0]!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe(`/collections/${COLLECTION}/points`);
    expect(req.query.get("wait")).toBe("true");
    expect(req.headers.get("api-key")).toBe(FAKE_KEY);
    expect(req.body.points).toEqual([
      { id: pointId("doc-1#0"), vector: [1, 0, 0], payload: { ...items[0]!.metadata, _blokId: "doc-1#0" } },
      { id: UUID, vector: [0, 1, 0], payload: { ...items[1]!.metadata, _blokId: UUID } },
    ]);
  });

  test("a non-UUID id maps to the same RFC 4122 version 5 UUID every time", () => {
    expect(pointId("doc-1#0")).toBe(pointId("doc-1#0"));
    expect(pointId("doc-1#0")).not.toBe(pointId("doc-1#1"));
    expect(pointId("doc-1#0")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(pointId(UUID.toUpperCase())).toBe(UUID);
  });

  test("idempotent by id: the same items twice leave one point per id", async () => {
    await upsert({ collection: COLLECTION, items }, ctx());
    await upsert({ collection: COLLECTION, items: [{ ...items[0]!, metadata: { source: "new.md" } }] }, ctx());
    expect(fake.points.size).toBe(2);
    expect(fake.points.get(pointId("doc-1#0"))!.payload).toEqual({ source: "new.md", _blokId: "doc-1#0" });
  });

  test("a named vector goes under its name", async () => {
    fake.script({ method: "PUT", path: "/collections/docs/points", body: { result: { operation_id: 1, status: "completed" }, status: "ok", time: 0 } });
    await upsert({ collection: COLLECTION, using: "text", items: [items[0]!] }, ctx());
    expect(fake.requests[0]!.body.points[0].vector).toEqual({ text: [1, 0, 0] });
  });

  test("no apiKey (a local Qdrant): no api-key header", async () => {
    fake.script({ method: "PUT", path: "/collections/docs/points", body: { result: { operation_id: 1, status: "completed" }, status: "ok", time: 0 } });
    await upsert({ collection: COLLECTION, items: [items[0]!] }, ctx({ apiKey: undefined }));
    expect(fake.requests[0]!.headers.get("api-key")).toBeNull();
  });

  test("no apiBase in the connection: a configuration error, nothing sent", async () => {
    const e: any = await upsert({ collection: COLLECTION, items }, ctx({ apiBase: undefined })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("refused locally (invalid_input), nothing sent", () => {
    const bad: [string, any][] = [
      ["no items", { collection: COLLECTION, items: [] }],
      ["an empty id", { collection: COLLECTION, items: [{ id: "", vector: [1, 0, 0], metadata: {} }] }],
      ["an empty vector", { collection: COLLECTION, items: [{ id: "a", vector: [], metadata: {} }] }],
      ["a non-finite number", { collection: COLLECTION, items: [{ id: "a", vector: [1, Number.NaN, 0], metadata: {} }] }],
      ["a number inside the metadata that JSON cannot say", { collection: COLLECTION, items: [{ id: "a", vector: [1, 0, 0], metadata: { a: { b: [Number.NaN] } } }] }],
      ["the reserved _blokId key", { collection: COLLECTION, items: [{ id: "a", vector: [1, 0, 0], metadata: { _blokId: "x" } }] }],
      ["an id twice", { collection: COLLECTION, items: [items[0], items[0]] }],
    ];
    for (const [name, input] of bad)
      test(name, async () => {
        expect((await failure(upsert(input, ctx()), upsertContract)).code).toBe("invalid_input");
        expect(fake.requests).toHaveLength(0);
      });
  });

  describe("errors", () => {
    test("Qdrant's 400 (wrong dimension): invalid_input with Qdrant's words", async () => {
      const e = await failure(upsert({ collection: COLLECTION, items: [{ id: "a", vector: [1, 0], metadata: {} }] }, ctx()), upsertContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("expected dim: 3");
    });
    test("an unknown collection: not_found", async () => {
      expect((await failure(upsert({ collection: "nope", items }, ctx()), upsertContract)).code).toBe("not_found");
    });
    test("a wrong key: unauthorized", async () => {
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx({ apiKey: "wrong" })), upsertContract)).code).toBe("unauthorized");
    });
    test("403 (a read-only key): forbidden", async () => {
      fake.script({ path: "/collections/docs/points", status: 403, body: { status: { error: "Forbidden: write access required" }, result: null, time: 0 } });
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx()), upsertContract)).code).toBe("forbidden");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/collections/docs/points", status: 429, body: { status: { error: "Too many requests" }, result: null, time: 0 } });
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx()), upsertContract)).code).toBe("rate_limited");
    });
    test("5xx: upstream_unavailable", async () => {
      fake.script({ path: "/collections/docs/points", status: 503, body: { status: { error: "Service Unavailable" }, result: null, time: 0 } });
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx()), upsertContract)).code).toBe("upstream_unavailable");
    });
    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/collections/docs/points", drop: true, times: 2 }); // Bun may resend an idempotent PUT once
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx()), upsertContract)).code).toBe("upstream_unavailable");
    });
    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx({ apiBase: "http://127.0.0.1:1" })), upsertContract)).code).toBe("upstream_unavailable");
    });
    test("no answer in time: timeout", async () => {
      settings.timeoutMs = 100;
      expect((await failure(upsert({ collection: COLLECTION, items }, ctx({ apiBase: `http://127.0.0.1:${silent.port}` })), upsertContract)).code).toBe("timeout");
    });
    test("every error the contract lists as passing is retryable (upsert by id is idempotent)", () => {
      expect(upsertContract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
    });
  });
});

describe("qdrant/query@1", () => {
  beforeEach(async () => {
    await upsert({ collection: COLLECTION, items: [...items, { id: "doc-3", vector: [0.9, 0.1, 0], metadata: { source: "a.md", page: 3, public: true, tags: ["faq"] } }] }, ctx());
    fake.reset();
  });

  test("POSTs the vector to points/query with payload, answers the string ids, scores and metadata", async () => {
    const out = await query({ collection: COLLECTION, vector: [1, 0, 0], topK: 2 }, ctx());
    fits(queryContract.output, out);
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: `/collections/${COLLECTION}/points/query`,
      body: { query: [1, 0, 0], limit: 2, with_payload: true },
    });
    expect(fake.requests[0]!.headers.get("api-key")).toBe(FAKE_KEY);
    expect(out.matches.map((m) => m.id)).toEqual(["doc-1#0", "doc-3"]);
    expect(out.matches[0]).toEqual({ id: "doc-1#0", score: 1, metadata: items[0]!.metadata });
  });

  test("an equality filter: a scalar is match.value, a list is match.any, a fraction a closed range", async () => {
    const out = await query({ collection: COLLECTION, vector: [1, 0, 0], topK: 10, filter: { source: "a.md", tags: ["billing", "x"] } }, ctx());
    expect(fake.requests[0]!.body.filter).toEqual({
      must: [
        { key: "source", match: { value: "a.md" } },
        { key: "tags", match: { any: ["billing", "x"] } },
      ],
    });
    expect(out.matches.map((m) => m.id)).toEqual(["doc-1#0"]);
    const frac = await query({ collection: COLLECTION, vector: [0, 1, 0], topK: 10, filter: { page: 2.5 } }, ctx());
    expect(fake.requests[1]!.body.filter).toEqual({ must: [{ key: "page", range: { gte: 2.5, lte: 2.5 } }] });
    expect(frac.matches.map((m) => m.id)).toEqual([UUID]);
  });

  test("a point written by someone else: its numeric id as a string, its whole payload", async () => {
    fake.points.set("7", { id: 7, vector: [0, 0, 1], payload: { title: "x", nested: { a: 1 }, nums: [1, 2], none: null } });
    const out = await query({ collection: COLLECTION, vector: [0, 0, 1], topK: 1 }, ctx());
    expect(out.matches).toEqual([{ id: "7", score: 1, metadata: { title: "x", nested: { a: 1 }, nums: [1, 2], none: null } }]);
  });

  test("metadata inside metadata comes back as it was, and `a.b` filters on the field inside", async () => {
    const metadata = { content: "text", metadata: { source: "blob", loc: { lines: { from: 1, to: 2 } }, nums: [1, 2], none: null } };
    await upsert({ collection: COLLECTION, items: [{ id: "deep", vector: [0, 0, 1], metadata }] }, ctx());
    const out = await query({ collection: COLLECTION, vector: [0, 0, 1], topK: 5, filter: { "metadata.source": "blob", "metadata.loc.lines.to": 2 } }, ctx());
    expect(out.matches).toEqual([{ id: "deep", score: 1, metadata }]);
  });

  test("a named vector and a score threshold pass through", async () => {
    fake.script({ path: "/collections/docs/points/query", body: { result: { points: [] }, status: "ok", time: 0 } });
    const out = await query({ collection: COLLECTION, vector: [1, 0, 0], topK: 3, using: "text", scoreThreshold: 0.5 }, ctx());
    expect(out).toEqual({ matches: [] });
    expect(fake.requests[0]!.body).toMatchObject({ using: "text", score_threshold: 0.5 });
  });

  describe("errors", () => {
    test("refused locally: invalid_input, nothing sent", async () => {
      for (const input of [
        { collection: COLLECTION, vector: [], topK: 1 },
        { collection: COLLECTION, vector: [1, 0, 0], topK: 0 },
        { collection: COLLECTION, vector: [1, 0, 0], topK: 1, filter: { a: { b: 1 } } },
      ])
        expect((await failure(query(input as any, ctx()), queryContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("an unknown collection: not_found", async () => {
      expect((await failure(query({ collection: "nope", vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("not_found");
    });
    test("Qdrant's 400: invalid_input", async () => {
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0], topK: 1 }, ctx()), queryContract)).code).toBe("invalid_input");
    });
    test("a wrong key: unauthorized", async () => {
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0, 0], topK: 1 }, ctx({ apiKey: "wrong" })), queryContract)).code).toBe("unauthorized");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/collections/docs/points/query", status: 403, body: { status: { error: "Forbidden" }, result: null, time: 0 } });
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("forbidden");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/collections/docs/points/query", status: 429, body: { status: { error: "Too many requests" }, result: null, time: 0 } });
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("rate_limited");
    });
    test("5xx and a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/collections/docs/points/query", status: 500, body: { status: { error: "boom" }, result: null, time: 0 } }, { path: "/collections/docs/points/query", drop: true, times: 2 });
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("upstream_unavailable");
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0, 0], topK: 1 }, ctx()), queryContract)).code).toBe("upstream_unavailable");
    });
    test("no answer in time: timeout", async () => {
      settings.timeoutMs = 100;
      expect((await failure(query({ collection: COLLECTION, vector: [1, 0, 0], topK: 1 }, ctx({ apiBase: `http://127.0.0.1:${silent.port}` })), queryContract)).code).toBe("timeout");
    });
  });
});
