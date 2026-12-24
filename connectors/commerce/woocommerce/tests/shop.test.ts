// The woocommerce nodes against the fake WooCommerce: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/shop";
import getOrder from "../nodes/v1/woocommerce/get-order/get-order";
import getOrderContract from "../nodes/v1/woocommerce/get-order/get-order.contract.json";
import createOrder from "../nodes/v1/woocommerce/create-order/create-order";
import createOrderContract from "../nodes/v1/woocommerce/create-order/create-order.contract.json";
import addOrderNote from "../nodes/v1/woocommerce/add-order-note/add-order-note";
import addOrderNoteContract from "../nodes/v1/woocommerce/add-order-note/add-order-note.contract.json";
import listProducts from "../nodes/v1/woocommerce/list-products/list-products";
import listProductsContract from "../nodes/v1/woocommerce/list-products/list-products.contract.json";
import deleteProduct from "../nodes/v1/woocommerce/delete-product/delete-product";
import deleteProductContract from "../nodes/v1/woocommerce/delete-product/delete-product.contract.json";
import listCustomers from "../nodes/v1/woocommerce/list-customers/list-customers";
import listCustomersContract from "../nodes/v1/woocommerce/list-customers/list-customers.contract.json";
import createCustomer from "../nodes/v1/woocommerce/create-customer/create-customer";
import createCustomerContract from "../nodes/v1/woocommerce/create-customer/create-customer.contract.json";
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

describe("woocommerce/get-order@1", () => {
  const input = { orderId: 9 };

  test("GET /wp-json/wc/v3/orders/9: what it sends and what it answers", async () => {
    const out = await getOrder(input as any, ctx());
    expect(out).toEqual({ id: 9, number: "9", orderStatus: "processing", currency: "BRL", total: "50.00", createdAt: "2026-12-01T00:00:00", customerId: 0, email: "ana@example.com", phone: "", paymentMethod: "", note: "", items: [ { productId: 3, name: "Mug", quantity: 2, sku: null, total: "50.00" } ], billing: { email: "ana@example.com" }, shipping: {}, payUrl: null } as any);
    fits(out, getOrderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wc/v3/orders/9");
  });
});

describe("woocommerce/create-order@1", () => {
  const input = { items: [ { productId: 3, quantity: 2 } ], billing: { firstName: "Ana", address1: "Rua A, 1", email: "ana@example.com" }, metadata: { source: "whatsapp" } };

  test("POST /wp-json/wc/v3/orders: what it sends and what it answers", async () => {
    const out = await createOrder(input as any, ctx());
    expect(out).toEqual({ status: "created", order: { id: 9, number: "9", orderStatus: "processing", currency: "BRL", total: "50.00", createdAt: "2026-12-01T00:00:00", customerId: 0, email: "ana@example.com", phone: "", paymentMethod: "", note: "", items: [ { productId: 3, name: "Mug", quantity: 2, sku: null, total: "50.00" } ], billing: { email: "ana@example.com" }, shipping: {}, payUrl: null } } as any);
    fits(out, createOrderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wc/v3/orders");
    expect(req.body).toEqual({ line_items: [ { product_id: 3, quantity: 2 } ], billing: { first_name: "Ana", address_1: "Rua A, 1", email: "ana@example.com" }, meta_data: [ { key: "source", value: "whatsapp" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createOrder(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createOrderContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("woocommerce/add-order-note@1", () => {
  const input = { orderId: 9, note: "Shipped", toCustomer: true };

  test("POST /wp-json/wc/v3/orders/9/notes: what it sends and what it answers", async () => {
    const out = await addOrderNote(input as any, ctx());
    expect(out).toEqual({ status: "created", noteId: 77 } as any);
    fits(out, addOrderNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wc/v3/orders/9/notes");
    expect(req.body).toEqual({ note: "Shipped", customer_note: true });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addOrderNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addOrderNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("woocommerce/list-products@1", () => {
  const input = { search: "mug" };

  test("GET /wp-json/wc/v3/products: what it sends and what it answers", async () => {
    const out = await listProducts(input as any, ctx());
    expect(out).toEqual({ products: [ { id: 3, name: "Mug", sku: "M1", type: "simple", status: "publish", price: "25.00", regularPrice: "25.00", salePrice: "", stock: 4, inStock: true, url: "https://shop/mug", categories: [ "Home" ], images: [ "https://shop/m.png" ] } ], total: 11, pages: 2 } as any);
    fits(out, listProductsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wc/v3/products");
    expect(Object.fromEntries(req.query)).toEqual({ search: "mug", page: "1", per_page: "20" });
  });
});

describe("woocommerce/delete-product@1", () => {
  const input = { productId: 3 };

  test("DELETE /wp-json/wc/v3/products/3: what it sends and what it answers", async () => {
    const out = await deleteProduct(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteProductContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/wp-json/wc/v3/products/3");
    expect(Object.fromEntries(req.query)).toEqual({ force: "false" });
  });

  test("already gone: no error", async () => {
    expect(await deleteProduct({ productId: 99 }, ctx())).toEqual({ deleted: false });
  });
});

describe("woocommerce/list-customers@1", () => {
  const input = { email: "ana@example.com" };

  test("GET /wp-json/wc/v3/customers: what it sends and what it answers", async () => {
    const out = await listCustomers(input as any, ctx());
    expect(out).toEqual({ customers: [ { id: 5, email: "ana@example.com", firstName: "Ana", lastName: "", username: "ana", createdAt: "2026-12-01T00:00:00", paying: true, billing: {} } ], total: 11, pages: 2 } as any);
    fits(out, listCustomersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/wp-json/wc/v3/customers");
    expect(Object.fromEntries(req.query)).toEqual({ email: "ana@example.com", page: "1", per_page: "20" });
  });
});

describe("woocommerce/create-customer@1", () => {
  const input = { email: "ana@example.com", firstName: "Ana" };

  test("POST /wp-json/wc/v3/customers: what it sends and what it answers", async () => {
    const out = await createCustomer(input as any, ctx());
    expect(out).toEqual({ customerId: 5 } as any);
    fits(out, createCustomerContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wp-json/wc/v3/customers");
    expect(req.body).toEqual({ email: "ana@example.com", first_name: "Ana" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getOrder, { orderId: 9 }, getOrderContract, "/wp-json/wc/v3/orders/9"],
  [createOrder, { items: [ { productId: 3, quantity: 2 } ], billing: { firstName: "Ana", address1: "Rua A, 1", email: "ana@example.com" }, metadata: { source: "whatsapp" } }, createOrderContract, "/wp-json/wc/v3/orders"],
  [addOrderNote, { orderId: 9, note: "Shipped", toCustomer: true }, addOrderNoteContract, "/wp-json/wc/v3/orders/9/notes"],
  [listProducts, { search: "mug" }, listProductsContract, "/wp-json/wc/v3/products"],
  [deleteProduct, { productId: 3 }, deleteProductContract, "/wp-json/wc/v3/products/3"],
  [listCustomers, { email: "ana@example.com" }, listCustomersContract, "/wp-json/wc/v3/customers"],
  [createCustomer, { email: "ana@example.com", firstName: "Ana" }, createCustomerContract, "/wp-json/wc/v3/customers"],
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
    if (status === 404 && ["woocommerce/delete-product@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { woocommerce: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
