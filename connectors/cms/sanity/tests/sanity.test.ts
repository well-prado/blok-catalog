// The sanity nodes against the fake Sanity HTTP API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { DATASET, PROJECT_ID, TOKEN, startFakeSanity } from "../fake/server";
import queryContract from "../nodes/v1/sanity/query/query.contract.json";
import mutateContract from "../nodes/v1/sanity/mutate/mutate.contract.json";
import query from "../nodes/v1/sanity/query/query";
import mutate, { stableId } from "../nodes/v1/sanity/mutate/mutate";
import { apiVersionOf } from "../nodes/v1/sanity/lib/client";

const fake = startFakeSanity();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.docs.clear();
  fake.docs.set("post-1", { _id: "post-1", _type: "post", title: "Hello", slug: { current: "hello" }, _rev: "r0" });
  fake.docs.set("post-2", { _id: "post-2", _type: "post", title: "World", _rev: "r0" });
  fake.docs.set("drafts.post-3", { _id: "drafts.post-3", _type: "post", title: "Draft", _rev: "r0" });
});

const conn = (over: Record<string, unknown> = {}) => ({ sanity: { projectId: PROJECT_ID, dataset: DATASET, token: TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:cms", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(TOKEN);
  return e as Error & { code: string };
}

function fitsContract(schema: any, out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required) expect(out).toHaveProperty(k);
}

test("query reads (timeout retryable); mutate writes (timeout not retryable)", () => {
  expect(queryContract.effects).toEqual([]);
  expect(queryContract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  expect(mutateContract.effects).toEqual(["sanity.write"]);
  expect(mutateContract.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
});

test("apiVersion: a date (with or without v), 1 or X; default 2025-02-19", () => {
  expect(apiVersionOf()).toBe("2025-02-19");
  expect(apiVersionOf("v2024-01-01")).toBe("2024-01-01");
  expect(apiVersionOf("1")).toBe("1");
  expect(() => apiVersionOf("latest")).toThrow();
});

describe("sanity/query@1", () => {
  test("GET /v{version}/data/query/{dataset} with each param as $name=<JSON>, the bearer token", async () => {
    const out = await query({ query: '*[_type == $type] | order(_id)', params: { type: "post" } }, ctx());
    expect(out.result).toEqual([
      { _id: "post-1", _type: "post", title: "Hello", slug: { current: "hello" }, _rev: "r0" },
      { _id: "post-2", _type: "post", title: "World", _rev: "r0" },
    ]);
    expect(out.ms).toBe(3);
    fitsContract(queryContract.output, out);
    const req = fake.requests[0]!;
    expect(req).toMatchObject({ method: "GET", path: `/v2025-02-19/data/query/${DATASET}` });
    expect(req.query.get("$type")).toBe('"post"');
    expect(req.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("one document, a number, and null for nothing", async () => {
    expect((await query({ query: '*[_id == "post-2"][0]' }, ctx())).result).toMatchObject({ title: "World" });
    expect((await query({ query: '*[_id == $id][0]', params: { $id: "nope" } }, ctx())).result).toBeNull();
    expect((await query({ query: 'count(*[_type == "post"])' }, ctx())).result).toBe(2);
  });

  test("no token (a public dataset): no Authorization header", async () => {
    await query({ query: 'count(*[_type == "post"])' }, ctx({ connections: conn({ token: undefined }) }));
    expect(fake.requests[0]!.headers.get("authorization")).toBeNull();
  });

  test("perspective and the connection's apiVersion go on the URL", async () => {
    await query({ query: 'count(*[_type == "post"])', perspective: "drafts" }, ctx({ connections: conn({ apiVersion: "2024-06-01" }) }));
    expect(fake.requests[0]!.path).toBe(`/v2024-06-01/data/query/${DATASET}`);
    expect(fake.requests[0]!.query.get("perspective")).toBe("drafts");
  });

  test("a long query goes as a POST body", async () => {
    const out = await query({ query: '*[_id == $id][0]', params: { id: "post-1", pad: "x".repeat(9000) } }, ctx());
    expect(out.result).toMatchObject({ title: "Hello" });
    expect(fake.requests[0]).toMatchObject({ method: "POST", body: { query: '*[_id == $id][0]', params: { id: "post-1" } } });
  });

  test("a GROQ error: invalid_input in Sanity's words", async () => {
    const e = await failure(queryContract, query({ query: "*[_type == " }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "queryParseError: expected '}' following object body" });
  });

  test("an unknown dataset: not_found", async () => {
    expect((await failure(queryContract, query({ query: "count(*)" }, ctx({ connections: conn({ dataset: "nope" }) })))).code).toBe("not_found");
  });
});

describe("sanity/mutate@1", () => {
  test("POST /data/mutate/{dataset}?returnIds=true&visibility=sync; the transaction's results", async () => {
    const out = await mutate(
      { mutations: [{ createOrReplace: { _id: "post-9", _type: "post", title: "New" } }, { patch: { id: "post-1", set: { title: "Hi" } } }, { delete: { id: "post-2" } }] },
      ctx(),
    );
    expect(out).toEqual({
      transactionId: "tx-0",
      results: [
        { id: "post-9", operation: "create" },
        { id: "post-1", operation: "update" },
        { id: "post-2", operation: "delete" },
      ],
    });
    fitsContract(mutateContract.output, out);
    const req = fake.requests[0]!;
    expect(req).toMatchObject({ method: "POST", path: `/v2025-02-19/data/mutate/${DATASET}` });
    expect(Object.fromEntries(req.query)).toEqual({ returnIds: "true", visibility: "sync" });
    expect(fake.docs.get("post-1")!.title).toBe("Hi");
    expect(fake.docs.has("post-2")).toBe(false);
  });

  test("a create without _id gets a step-stable id as createIfNotExists: a replay creates nothing more", async () => {
    const input = { mutations: [{ create: { _type: "comment", text: "first!" } }] };
    const one = await mutate(input, ctx());
    const id = stableId("run_1:cms", 0);
    expect(one.results).toEqual([{ id, operation: "create" }]);
    expect(fake.requests[0]!.body.mutations).toEqual([{ createIfNotExists: { _type: "comment", text: "first!", _id: id } }]);
    const again = await mutate(input, ctx({ stepStarts: 2, attempt: 2 }));
    expect(again.results).toEqual([{ id, operation: "none" }]);
    expect([...fake.docs.values()].filter((d) => d._type === "comment")).toHaveLength(1);
  });

  test("a create with its own _id that exists: conflict", async () => {
    const e = await failure(mutateContract, mutate({ mutations: [{ create: { _id: "post-1", _type: "post" } }] }, ctx()));
    expect(e).toMatchObject({ code: "conflict", message: 'mutationError: Document by ID "post-1" already exists' });
  });

  test("a stale ifRevisionID: conflict; a patch of a missing document: not_found", async () => {
    expect((await failure(mutateContract, mutate({ mutations: [{ patch: { id: "post-1", ifRevisionID: "old", set: { a: 1 } } }] }, ctx()))).code).toBe("conflict");
    expect((await failure(mutateContract, mutate({ mutations: [{ patch: { id: "ghost", set: { a: 1 } } }] }, ctx()))).code).toBe("not_found");
  });

  test("dryRun answers without writing", async () => {
    const out = await mutate({ mutations: [{ delete: { id: "post-1" } }], dryRun: true }, ctx());
    expect(out.results).toEqual([{ id: "post-1", operation: "delete" }]);
    expect(fake.requests[0]!.query.get("dryRun")).toBe("true");
    expect(fake.docs.has("post-1")).toBe(true);
  });

  test("a mutation with no kind or two kinds, or an empty list: invalid_input, nothing sent", async () => {
    expect((await failure(mutateContract, mutate({ mutations: [{ upsert: {} }] }, ctx()))).code).toBe("invalid_input");
    expect((await failure(mutateContract, mutate({ mutations: [{ create: { _type: "a" }, delete: { id: "x" } }] }, ctx()))).code).toBe("invalid_input");
    expect((await failure(mutateContract, mutate({ mutations: [] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a validation error (400): invalid_input", async () => {
    expect((await failure(mutateContract, mutate({ mutations: [{ createOrReplace: { _id: "x" } }] }, ctx()))).code).toBe("invalid_input");
  });

  test("no token: unauthorized, nothing sent (a write needs one)", async () => {
    expect((await failure(mutateContract, mutate({ mutations: [{ delete: { id: "post-1" } }] }, ctx({ connections: conn({ token: undefined }) })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a token without write permission (403): forbidden", async () => {
    fake.script({ path: "/*/data/mutate/*", status: 403, body: { statusCode: 403, error: "Forbidden", message: 'Insufficient permissions; permission "update" required' } });
    expect((await failure(mutateContract, mutate({ mutations: [{ delete: { id: "post-1" } }] }, ctx()))).code).toBe("forbidden");
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["query", queryContract, "/*/data/query/*", (c: any) => query({ query: 'count(*[_type == "post"])' }, c)],
    ["mutate", mutateContract, "/*/data/mutate/*", (c: any) => mutate({ mutations: [{ delete: { id: "post-1" } }] }, c)],
  ] as const;
  for (const [name, contract, path, call] of calls) {
    describe(name, () => {
      test("no projectId or dataset: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ projectId: undefined }) })))).code).toBe("unauthorized");
        expect((await failure(contract, call(ctx({ connections: conn({ dataset: undefined }) })))).code).toBe("unauthorized");
        expect((await failure(contract, call(ctx({ connections: conn({ dataset: "../x" }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("a wrong token (401): unauthorized, without the token", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ token: "wrong-token-123" }) })));
        expect(e).toMatchObject({ code: "unauthorized", message: "Unauthorized: Session not found" });
      });
      test("429: rate_limited", async () => {
        fake.script({ path, status: 429, body: { statusCode: 429, error: "Too Many Requests", message: "Rate limit exceeded" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("a 5xx: upstream_unavailable", async () => {
        fake.script({ path, status: 502 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path, drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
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
