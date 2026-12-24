// The woocommerce nodes against the fake WooCommerce: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listOrders from "../nodes/v1/woocommerce/list-orders/list-orders";
import listOrdersContract from "../nodes/v1/woocommerce/list-orders/list-orders.contract.json";
import updateOrder from "../nodes/v1/woocommerce/update-order/update-order";
import updateOrderContract from "../nodes/v1/woocommerce/update-order/update-order.contract.json";
import createProduct from "../nodes/v1/woocommerce/create-product/create-product";
import createProductContract from "../nodes/v1/woocommerce/create-product/create-product.contract.json";
import updateProduct from "../nodes/v1/woocommerce/update-product/update-product";
import updateProductContract from "../nodes/v1/woocommerce/update-product/update-product.contract.json";
import verifyWebhook from "../nodes/v1/woocommerce/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/woocommerce/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { consumerKey: "fake-woocommerce-consumerkey", consumerSecret: "fake-woocommerce-consumersecret" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { woocommerce: { ...conn, siteUrl: fake.url } },
  ...over,
});

describe("woocommerce/list-orders@1", () => {
  const input = { status: "processing" };

  test("GET /wp-json/wc/v3/orders: what it sends and what it answers", async () => {
    const out = await listOrders(input as any, ctx());
    expect(out).toEqual({ orders: [ { id: 727, number: "727", orderStatus: "processing", currency: "BRL", total: "29.35", createdAt: "2026-12-01T00:00:00", email: "ada@example.com", items: [ { name: "Mug", quantity: 2, sku: "MUG", total: "19.90" } ] } ], total: 41, pages: 3 } as any);
    fits(out, listOrdersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wc/v3/orders");
    expect(Object.fromEntries(req.query)).toEqual({ status: "processing", page: "1", per_page: "20" });
  });
});

describe("woocommerce/update-order@1", () => {
  const input = { orderId: 727, status: "completed" };

  test("PUT /wp-json/wc/v3/orders/727: what it sends and what it answers", async () => {
    const out = await updateOrder(input as any, ctx());
    expect(out).toEqual({ id: 727, orderStatus: "completed" } as any);
    fits(out, updateOrderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/wp-json/wc/v3/orders/727");
    expect(req.body).toEqual({ status: "completed" });
  });
});

describe("woocommerce/create-product@1", () => {
  const input = { name: "Mug", sku: "MUG", price: "19.90", stock: 5 };

  test("POST /wp-json/wc/v3/products: what it sends and what it answers", async () => {
    const out = await createProduct(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 794, url: "https://shop.example.com/product/mug/" } as any);
    fits(out, createProductContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wc/v3/products");
    expect(req.body).toEqual({ name: "Mug", sku: "MUG", regular_price: "19.90", manage_stock: true, stock_quantity: 5 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createProduct(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createProductContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("woocommerce/update-product@1", () => {
  const input = { productId: 794, price: "24.90" };

  test("PUT /wp-json/wc/v3/products/794: what it sends and what it answers", async () => {
    const out = await updateProduct(input as any, ctx());
    expect(out).toEqual({ id: 794, url: "https://shop.example.com/product/mug/" } as any);
    fits(out, updateProductContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/wp-json/wc/v3/products/794");
    expect(req.body).toEqual({ regular_price: "24.90" });
  });
});

describe("woocommerce/verify-webhook@1", () => {
  test("a connection without webhookSecret is a configuration error, never a pass", async () => {
    const e: any = await verifyWebhook({ signature: "", body: "{}" }, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listOrders, { status: "processing" }, listOrdersContract, "/wp-json/wc/v3/orders"],
  [updateOrder, { orderId: 727, status: "completed" }, updateOrderContract, "/wp-json/wc/v3/orders/727"],
  [createProduct, { name: "Mug", sku: "MUG", price: "19.90", stock: 5 }, createProductContract, "/wp-json/wc/v3/products"],
  [updateProduct, { productId: 794, price: "24.90" }, updateProductContract, "/wp-json/wc/v3/products/794"],
];

test("a 400 for an order or a product that isn't there: not_found", async () => {
  fake.script({ path: "/wp-json/wc/v3/orders/727", status: 400, body: { code: "woocommerce_rest_shop_order_invalid_id", message: "ID is invalid.", data: { status: 400 } } });
  expect((await failure(updateOrder({ orderId: 727, status: "completed" }, ctx()), updateOrderContract, conn)).code).toBe("not_found");
});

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
    const e: any = await run(input, ctx({ connections: { woocommerce: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
