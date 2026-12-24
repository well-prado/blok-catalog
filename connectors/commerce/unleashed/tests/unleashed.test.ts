// The unleashed nodes against the fake Unleashed: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listProducts from "../nodes/v1/unleashed/list-products/list-products";
import listProductsContract from "../nodes/v1/unleashed/list-products/list-products.contract.json";
import listStock from "../nodes/v1/unleashed/list-stock/list-stock";
import listStockContract from "../nodes/v1/unleashed/list-stock/list-stock.contract.json";
import getStock from "../nodes/v1/unleashed/get-stock/get-stock";
import getStockContract from "../nodes/v1/unleashed/get-stock/get-stock.contract.json";
import listOrders from "../nodes/v1/unleashed/list-orders/list-orders";
import listOrdersContract from "../nodes/v1/unleashed/list-orders/list-orders.contract.json";
import getOrder from "../nodes/v1/unleashed/get-order/get-order";
import getOrderContract from "../nodes/v1/unleashed/get-order/get-order.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiId: "fake-unleashed-apiid", apiKey: "fake-unleashed-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { unleashed: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("unleashed/list-products@1", () => {
  const input = { search: "nails" };

  test("GET /Products/1: what it sends and what it answers", async () => {
    const out = await listProducts(input as any, ctx());
    expect(out).toEqual({ products: [ { productId: "23280680-a2bd-4873-a390-501e0f3399d1", code: "NAIL-M", description: "Medium Nails", barcode: null, group: "Nails", sellPrice: 2, purchasePrice: 1, obsolete: false, updatedAt: "2019-08-05T00:00:00.000Z" } ], total: 1, pages: 1 } as any);
    fits(out, listProductsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/Products/1");
    expect(Object.fromEntries(req.query)).toEqual({ product: "nails", pageSize: "200" });
  });
});

describe("unleashed/list-stock@1", () => {
  const input = { warehouseCode: "MAIN", productIds: [ "a", "b" ] };

  test("GET /StockOnHand/1: what it sends and what it answers", async () => {
    const out = await listStock(input as any, ctx());
    expect(out).toEqual({ stock: [ { productId: "23280680-a2bd-4873-a390-501e0f3399d1", productCode: "NAIL-M", product: "Medium Nails", warehouseCode: "MAIN", onHand: 10, allocated: 3, available: 7, onPurchase: 0, averageCost: 1.5 } ], total: 1, pages: 1 } as any);
    fits(out, listStockContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/StockOnHand/1");
    expect(Object.fromEntries(req.query)).toEqual({ warehouseCode: "MAIN", productId: "a,b", pageSize: "200" });
  });
});

describe("unleashed/get-stock@1", () => {
  const input = { productId: "23280680-a2bd-4873-a390-501e0f3399d1" };

  test("GET /StockOnHand/23280680-a2bd-4873-a390-501e0f3399d1: what it sends and what it answers", async () => {
    const out = await getStock(input as any, ctx());
    expect(out).toEqual({ stock: { productId: "23280680-a2bd-4873-a390-501e0f3399d1", productCode: "NAIL-M", product: "Medium Nails", warehouseCode: "MAIN", onHand: 10, allocated: 3, available: 7, onPurchase: 0, averageCost: 1.5 } } as any);
    fits(out, getStockContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/StockOnHand/23280680-a2bd-4873-a390-501e0f3399d1");
  });
});

describe("unleashed/list-orders@1", () => {
  const input = { status: "Parked" };

  test("GET /SalesOrders/1: what it sends and what it answers", async () => {
    const out = await listOrders(input as any, ctx());
    expect(out).toEqual({ orders: [ { orderId: "23280680-a2bd-4873-a390-501e0f3399d1", number: "SO-138", orderStatus: "Parked", orderedAt: "2019-08-05T00:00:00.000Z", requiredAt: "2019-08-05T00:00:00.000Z", completedAt: null, customerCode: "WADE", customerName: "Wade's", warehouseCode: "MAIN", currency: "GBP", subtotal: 10, tax: 2, total: 12 } ], total: 1, pages: 1 } as any);
    fits(out, listOrdersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/SalesOrders/1");
    expect(Object.fromEntries(req.query)).toEqual({ orderStatus: "Parked", pageSize: "200" });
  });
});

describe("unleashed/get-order@1", () => {
  const input = { orderId: "23280680-a2bd-4873-a390-501e0f3399d1" };

  test("GET /SalesOrders/23280680-a2bd-4873-a390-501e0f3399d1: what it sends and what it answers", async () => {
    const out = await getOrder(input as any, ctx());
    expect(out).toEqual({ order: { orderId: "23280680-a2bd-4873-a390-501e0f3399d1", number: "SO-138", orderStatus: "Parked", orderedAt: "2019-08-05T00:00:00.000Z", requiredAt: "2019-08-05T00:00:00.000Z", completedAt: null, customerCode: "WADE", customerName: "Wade's", warehouseCode: "MAIN", currency: "GBP", subtotal: 10, tax: 2, total: 12, lines: [ { line: 1, productCode: "NAIL-M", product: "Medium Nails", quantity: 5, unitPrice: 2, total: 10 } ] } } as any);
    fits(out, getOrderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/SalesOrders/23280680-a2bd-4873-a390-501e0f3399d1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listProducts, { search: "nails" }, listProductsContract, "/Products/1"],
  [listStock, { warehouseCode: "MAIN", productIds: [ "a", "b" ] }, listStockContract, "/StockOnHand/1"],
  [getStock, { productId: "23280680-a2bd-4873-a390-501e0f3399d1" }, getStockContract, "/StockOnHand/23280680-a2bd-4873-a390-501e0f3399d1"],
  [listOrders, { status: "Parked" }, listOrdersContract, "/SalesOrders/1"],
  [getOrder, { orderId: "23280680-a2bd-4873-a390-501e0f3399d1" }, getOrderContract, "/SalesOrders/23280680-a2bd-4873-a390-501e0f3399d1"],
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
    const e: any = await run(input, ctx({ connections: { unleashed: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
