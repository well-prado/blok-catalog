// The shopify nodes against the fake Shopify: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listOrders from "../nodes/v1/shopify/list-orders/list-orders";
import listOrdersContract from "../nodes/v1/shopify/list-orders/list-orders.contract.json";
import listProducts from "../nodes/v1/shopify/list-products/list-products";
import listProductsContract from "../nodes/v1/shopify/list-products/list-products.contract.json";
import graphqlQuery from "../nodes/v1/shopify/graphql-query/graphql-query";
import graphqlQueryContract from "../nodes/v1/shopify/graphql-query/graphql-query.contract.json";
import graphqlMutation from "../nodes/v1/shopify/graphql-mutation/graphql-mutation";
import graphqlMutationContract from "../nodes/v1/shopify/graphql-mutation/graphql-mutation.contract.json";
import verifyWebhook from "../nodes/v1/shopify/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/shopify/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { shop: "blok-test.myshopify.com", accessToken: "fake-shopify-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { shopify: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("shopify/list-orders@1", () => {
  const input = { query: "financial_status:paid" };

  test("POST /admin/api/2026-10/graphql.json: what it sends and what it answers", async () => {
    const out = await listOrders(input as any, ctx());
    expect(out).toEqual({ orders: [ { id: "gid://shopify/Order/1", name: "#1001", createdAt: "2026-12-01T00:00:00Z", email: "ada@example.com", financialStatus: "PAID", fulfillmentStatus: "UNFULFILLED", total: "19.90", currency: "BRL", items: [ { title: "Mug", quantity: 2, sku: "MUG" } ] } ], cursor: "c2" } as any);
    fits(out, listOrdersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/admin/api/2026-10/graphql.json");
  });

  test("the filter travels as a variable", async () => {
    await listOrders(input, ctx());
    expect(fake.requests[0]!.body.variables).toEqual({ first: 20, query: "financial_status:paid" });
  });

  test.each([
    ["THROTTLED", "rate_limited"],
    ["ACCESS_DENIED", "forbidden"],
    ["undefinedField", "invalid_input"],
  ])("HTTP 200 with the error code %s: %s", async (theirs, ours) => {
    fake.script({ path: "/admin/api/2026-10/graphql.json", body: { errors: [{ message: "no", extensions: { code: theirs } }] } });
    expect((await failure(listOrders(input, ctx()), listOrdersContract, conn)).code).toBe(ours);
  });
});

describe("shopify/list-products@1", () => {
  const input = { limit: 5 };

  test("POST /admin/api/2026-10/graphql.json: what it sends and what it answers", async () => {
    const out = await listProducts(input as any, ctx());
    expect(out).toEqual({ products: [ { id: "gid://shopify/Product/1", title: "Mug", handle: "mug", productStatus: "ACTIVE", inventory: 5, variants: [ { id: "gid://shopify/ProductVariant/1", sku: "MUG", price: "9.95" } ] } ], cursor: null } as any);
    fits(out, listProductsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/admin/api/2026-10/graphql.json");
  });
});

describe("shopify/graphql-query@1", () => {
  const input = { query: "{ shop { name } }" };

  test("POST /admin/api/2026-10/graphql.json: what it sends and what it answers", async () => {
    const out = await graphqlQuery(input as any, ctx());
    expect(out).toEqual({ data: { shop: { name: "Blok" } } } as any);
    fits(out, graphqlQueryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/admin/api/2026-10/graphql.json");
    expect(req.body).toEqual({ query: "{ shop { name } }", variables: {} });
  });
});

describe("shopify/graphql-mutation@1", () => {
  const input = { mutation: "mutation ($id: ID!) { tagsAdd(id: $id, tags: [\"vip\"]) { node { id } userErrors { field message } } }", variables: { id: "gid://shopify/Order/1" } };

  test("POST /admin/api/2026-10/graphql.json: what it sends and what it answers", async () => {
    const out = await graphqlMutation(input as any, ctx());
    expect(out).toEqual({ status: "done", data: { tagsAdd: { node: { id: "gid://shopify/Order/1" }, userErrors: [] } } } as any);
    fits(out, graphqlMutationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/admin/api/2026-10/graphql.json");
  });

  test("a step that has started before sends nothing: maybe_done", async () => {
    const out = await graphqlMutation(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_done");
    fits(out, graphqlMutationContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("userErrors: provider_rejected, in Shopify's words", async () => {
    fake.script({ path: "/admin/api/2026-10/graphql.json", body: { data: { tagsAdd: { node: null, userErrors: [{ field: ["id"], message: "Order does not exist" }] } } } });
    const e = await failure(graphqlMutation(input, ctx()), graphqlMutationContract, conn);
    expect([e.code, e.message]).toEqual(["provider_rejected", "Order does not exist"]);
  });
});

describe("shopify/verify-webhook@1", () => {
  test("a connection without webhookSecret is a configuration error, never a pass", async () => {
    const e: any = await verifyWebhook({ signature: "", body: "{}" }, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listOrders, { query: "financial_status:paid" }, listOrdersContract, "/admin/api/2026-10/graphql.json"],
  [listProducts, { limit: 5 }, listProductsContract, "/admin/api/2026-10/graphql.json"],
  [graphqlQuery, { query: "{ shop { name } }" }, graphqlQueryContract, "/admin/api/2026-10/graphql.json"],
  [graphqlMutation, { mutation: "mutation ($id: ID!) { tagsAdd(id: $id, tags: [\"vip\"]) { node { id } userErrors { field message } } }", variables: { id: "gid://shopify/Order/1" } }, graphqlMutationContract, "/admin/api/2026-10/graphql.json"],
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
    const e: any = await run(input, ctx({ connections: { shopify: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
