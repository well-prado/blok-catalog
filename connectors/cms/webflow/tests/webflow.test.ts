// The webflow nodes against the fake Webflow: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createItem from "../nodes/v1/webflow/create-item/create-item";
import createItemContract from "../nodes/v1/webflow/create-item/create-item.contract.json";
import updateItem from "../nodes/v1/webflow/update-item/update-item";
import updateItemContract from "../nodes/v1/webflow/update-item/update-item.contract.json";
import listItems from "../nodes/v1/webflow/list-items/list-items";
import listItemsContract from "../nodes/v1/webflow/list-items/list-items.contract.json";
import publishItems from "../nodes/v1/webflow/publish-items/publish-items";
import publishItemsContract from "../nodes/v1/webflow/publish-items/publish-items.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-webflow-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { webflow: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("webflow/create-item@1", () => {
  const input = { collectionId: "c1", fields: { name: "Hello", slug: "hello" } };

  test("POST /collections/c1/items: what it sends and what it answers", async () => {
    const out = await createItem(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "i1" } as any);
    fits(out, createItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/collections/c1/items");
    expect(req.body).toEqual({ fieldData: { name: "Hello", slug: "hello" }, isDraft: false, isArchived: false });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createItem(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createItemContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("live goes to the live endpoint", async () => {
    await createItem({ ...input, live: true }, ctx());
    expect(fake.requests[0]!.path).toBe("/collections/c1/items/live");
  });
});

describe("webflow/update-item@1", () => {
  const input = { collectionId: "c1", itemId: "i1", fields: { name: "Hello" } };

  test("PATCH /collections/c1/items/i1: what it sends and what it answers", async () => {
    const out = await updateItem(input as any, ctx());
    expect(out).toEqual({ id: "i1", fields: { name: "Hello", slug: "hello" }, draft: false, archived: false, publishedAt: null, updatedAt: "2026-12-24T10:00:00Z" } as any);
    fits(out, updateItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/collections/c1/items/i1");
    expect(req.body).toEqual({ fieldData: { name: "Hello" } });
  });
});

describe("webflow/list-items@1", () => {
  const input = { collectionId: "c1", slug: "hello" };

  test("GET /collections/c1/items: what it sends and what it answers", async () => {
    const out = await listItems(input as any, ctx());
    expect(out).toEqual({ items: [ { id: "i1", fields: { name: "Hello", slug: "hello" }, draft: false, archived: false, publishedAt: null, updatedAt: "2026-12-24T10:00:00Z" } ], total: 1 } as any);
    fits(out, listItemsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/collections/c1/items");
    expect(Object.fromEntries(req.query)).toEqual({ slug: "hello", limit: "100" });
  });
});

describe("webflow/publish-items@1", () => {
  const input = { collectionId: "c1", itemIds: [ "i1" ] };

  test("POST /collections/c1/items/publish: what it sends and what it answers", async () => {
    const out = await publishItems(input as any, ctx());
    expect(out).toEqual({ published: [ "i1" ], problems: [] } as any);
    fits(out, publishItemsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/collections/c1/items/publish");
    expect(req.body).toEqual({ itemIds: [ "i1" ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createItem, { collectionId: "c1", fields: { name: "Hello", slug: "hello" } }, createItemContract, "/collections/c1/items"],
  [updateItem, { collectionId: "c1", itemId: "i1", fields: { name: "Hello" } }, updateItemContract, "/collections/c1/items/i1"],
  [listItems, { collectionId: "c1", slug: "hello" }, listItemsContract, "/collections/c1/items"],
  [publishItems, { collectionId: "c1", itemIds: [ "i1" ] }, publishItemsContract, "/collections/c1/items/publish"],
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
    const e: any = await run(input, ctx({ connections: { webflow: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
