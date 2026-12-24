// The crunchbase nodes against the fake Crunchbase: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import search from "../nodes/v1/crunchbase/search/search";
import searchContract from "../nodes/v1/crunchbase/search/search.contract.json";
import get from "../nodes/v1/crunchbase/get/get";
import getContract from "../nodes/v1/crunchbase/get/get.contract.json";
import findId from "../nodes/v1/crunchbase/find-id/find-id";
import findIdContract from "../nodes/v1/crunchbase/find-id/find-id.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-crunchbase-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { crunchbase: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("crunchbase/search@1", () => {
  const input = { kind: "organizations", fields: [ "identifier" ], filters: [ { field: "categories", operator: "includes", values: [ "c1" ] } ], orderBy: "rank_org", limit: 1 };

  test("POST /searches/organizations: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ items: [ { uuid: "u1", fields: { identifier: { value: "Loja", permalink: "loja" } } } ], total: 12, next: "u1" } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/searches/organizations");
    expect(req.body).toEqual({ field_ids: [ "identifier" ], query: [ { type: "predicate", field_id: "categories", operator_id: "includes", values: [ "c1" ] } ], order: [ { field_id: "rank_org", sort: "asc" } ], limit: 1 });
  });

  test("a page that is not full is the last", async () => {
    expect((await search({ ...input, limit: 2 } as any, ctx())).next).toBeNull();
  });
});

describe("crunchbase/get@1", () => {
  const input = { kind: "organizations", id: "loja", fields: [ "identifier", "founded_on" ], cards: [ "founders" ] };

  test("GET /entities/organizations/loja: what it sends and what it answers", async () => {
    const out = await get(input as any, ctx());
    expect(out).toEqual({ uuid: "u1", fields: { identifier: { uuid: "u1", value: "Loja" }, founded_on: { value: "2015-01-01", precision: "year" } }, cards: { founders: [ { identifier: { uuid: "p1", value: "Ana" } } ] } } as any);
    fits(out, getContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/entities/organizations/loja");
    expect(Object.fromEntries(req.query)).toEqual({ field_ids: "identifier,founded_on", card_ids: "founders" });
  });
});

describe("crunchbase/find-id@1", () => {
  const input = { text: "loj", kinds: [ "organizations", "people" ], limit: 1 };

  test("GET /autocompletes: what it sends and what it answers", async () => {
    const out = await findId(input as any, ctx());
    expect(out).toEqual({ matches: [ { uuid: "u1", name: "Loja", permalink: "loja", kind: "organization", description: "Sells." } ] } as any);
    fits(out, findIdContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/autocompletes");
    expect(Object.fromEntries(req.query)).toEqual({ query: "loj", collection_ids: "organizations,people", limit: "1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [search, { kind: "organizations", fields: [ "identifier" ], filters: [ { field: "categories", operator: "includes", values: [ "c1" ] } ], orderBy: "rank_org", limit: 1 }, searchContract, "/searches/organizations"],
  [get, { kind: "organizations", id: "loja", fields: [ "identifier", "founded_on" ], cards: [ "founders" ] }, getContract, "/entities/organizations/loja"],
  [findId, { text: "loj", kinds: [ "organizations", "people" ], limit: 1 }, findIdContract, "/autocompletes"],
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
    const e: any = await run(input, ctx({ connections: { crunchbase: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
