// The monday nodes against the fake monday.com: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createItem from "../nodes/v1/monday/create-item/create-item";
import createItemContract from "../nodes/v1/monday/create-item/create-item.contract.json";
import updateItem from "../nodes/v1/monday/update-item/update-item";
import updateItemContract from "../nodes/v1/monday/update-item/update-item.contract.json";
import listItems from "../nodes/v1/monday/list-items/list-items";
import listItemsContract from "../nodes/v1/monday/list-items/list-items.contract.json";
import graphql from "../nodes/v1/monday/graphql/graphql";
import graphqlContract from "../nodes/v1/monday/graphql/graphql.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-monday-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { monday: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("monday/create-item@1", () => {
  const input = { boardId: "77", name: "Ada", columnValues: { status: { label: "Done" } } };

  test("POST /v2: what it sends and what it answers", async () => {
    const out = await createItem(input as any, ctx());
    expect(out).toEqual({ id: "901", url: "https://x.monday.com/901" } as any);
    fits(out, createItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2");
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
    expect(req.headers.get("api-version")).toBe("2026-10");
  });

  test("the values travel as variables, columns as JSON text", async () => {
    await createItem(input as any, ctx());
    expect(fake.requests[0]!.body.variables).toEqual({ board: "77", name: "Ada", values: '{"status":{"label":"Done"}}' });
  });

  test.each([
    ["COMPLEXITY_BUDGET_EXHAUSTED", "rate_limited"],
    ["UserUnauthorizedException", "forbidden"],
    ["ResourceNotFoundException", "not_found"],
    ["ColumnValueException", "invalid_input"],
  ])("HTTP 200 with the error code %s: %s", async (theirs, ours) => {
    fake.script({ path: "/v2", body: { errors: [{ message: "no", extensions: { code: theirs } }] } });
    expect((await failure(createItem(input as any, ctx()), createItemContract, conn)).code).toBe(ours);
  });
});

describe("monday/update-item@1", () => {
  const input = { boardId: "77", itemId: "901", columnValues: { status: { label: "Done" } } };

  test("POST /v2: what it sends and what it answers", async () => {
    const out = await updateItem(input as any, ctx());
    expect(out).toEqual({ id: "901" } as any);
    fits(out, updateItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2");
  });
});

describe("monday/list-items@1", () => {
  const input = { boardId: "77" };

  test("POST /v2: what it sends and what it answers", async () => {
    const out = await listItems(input as any, ctx());
    expect(out).toEqual({ items: [ { id: "901", name: "Ada", groupId: "new", columns: [ { id: "status", text: "Done", value: "{\"index\":1}" } ] } ], cursor: "c2" } as any);
    fits(out, listItemsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2");
  });

  test("the next page goes by cursor", async () => {
    expect(await listItems({ cursor: "c2" }, ctx())).toEqual({ items: [], cursor: null });
    expect(fake.requests[0]!.body.variables).toEqual({ cursor: "c2", limit: 100 });
  });

  test("a board that is not there: not_found", async () => {
    fake.script({ path: "/v2", body: { data: { boards: [] } } });
    expect((await failure(listItems({ boardId: "1" }, ctx()), listItemsContract, conn)).code).toBe("not_found");
  });
});

describe("monday/graphql@1", () => {
  const input = { query: "{ me { id } }" };

  test("POST /v2: what it sends and what it answers", async () => {
    const out = await graphql(input as any, ctx());
    expect(out).toEqual({ data: { me: { id: "4" } } } as any);
    fits(out, graphqlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2");
    expect(req.body).toEqual({ query: "{ me { id } }", variables: {} });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createItem, { boardId: "77", name: "Ada", columnValues: { status: { label: "Done" } } }, createItemContract, "/v2"],
  [updateItem, { boardId: "77", itemId: "901", columnValues: { status: { label: "Done" } } }, updateItemContract, "/v2"],
  [listItems, { boardId: "77" }, listItemsContract, "/v2"],
  [graphql, { query: "{ me { id } }" }, graphqlContract, "/v2"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { monday: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
