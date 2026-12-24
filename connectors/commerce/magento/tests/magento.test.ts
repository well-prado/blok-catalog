// The magento nodes against the fake Adobe Commerce (Magento): the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listOrders from "../nodes/v1/magento/list-orders/list-orders";
import listOrdersContract from "../nodes/v1/magento/list-orders/list-orders.contract.json";
import getProduct from "../nodes/v1/magento/get-product/get-product";
import getProductContract from "../nodes/v1/magento/get-product/get-product.contract.json";
import updateProduct from "../nodes/v1/magento/update-product/update-product";
import updateProductContract from "../nodes/v1/magento/update-product/update-product.contract.json";
import setStock from "../nodes/v1/magento/set-stock/set-stock";
import setStockContract from "../nodes/v1/magento/set-stock/set-stock.contract.json";
import shipOrder from "../nodes/v1/magento/ship-order/ship-order";
import shipOrderContract from "../nodes/v1/magento/ship-order/ship-order.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-magento-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { magento: { ...conn, url: fake.url } },
  ...over,
});

describe("magento/list-orders@1", () => {
  const input = { status: "processing" };

  test("GET /rest/V1/orders: what it sends and what it answers", async () => {
    const out = await listOrders(input as any, ctx());
    expect(out).toEqual({ orders: [ { id: "12", number: "000000012", status: "processing", state: "processing", email: "ada@example.com", customer: "Ada Lovelace", total: 32, currency: "USD", createdAt: "2026-01-01 00:00:00", items: [ { itemId: "20", sku: "MUG", name: "Mug", quantity: 2, price: 16 } ] } ], total: 1 } as any);
    fits(out, listOrdersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/rest/V1/orders");
    expect(Object.fromEntries(req.query)).toEqual({ "searchCriteria[filter_groups][0][filters][0][field]": "status", "searchCriteria[filter_groups][0][filters][0][value]": "processing", "searchCriteria[filter_groups][0][filters][0][condition_type]": "eq", "searchCriteria[sortOrders][0][field]": "entity_id", "searchCriteria[sortOrders][0][direction]": "DESC", "searchCriteria[pageSize]": "20", "searchCriteria[currentPage]": "1" });
  });

  test("a refusal reads with its values in place", async () => {
    fake.script({ path: "/rest/V1/orders", status: 400, body: { message: 'The "%1" value of "%2" is wrong.', parameters: ["x", "status"] } });
    expect((await failure(listOrders(input as any, ctx()), listOrdersContract, conn)).message).toContain('The "x" value of "status" is wrong.');
  });
});

describe("magento/get-product@1", () => {
  const input = { sku: "MUG/1" };

  test("GET /rest/V1/products/MUG%2F1: what it sends and what it answers", async () => {
    const out = await getProduct(input as any, ctx());
    expect(out).toEqual({ id: "9", sku: "MUG/1", name: "Mug", price: 16, enabled: true, type: "simple", attributes: { color: "5" } } as any);
    fits(out, getProductContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/rest/V1/products/MUG%2F1");
  });
});

describe("magento/update-product@1", () => {
  const input = { sku: "MUG", price: 18 };

  test("PUT /rest/V1/products/MUG: what it sends and what it answers", async () => {
    const out = await updateProduct(input as any, ctx());
    expect(out).toEqual({ sku: "MUG", price: 18 } as any);
    fits(out, updateProductContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/rest/V1/products/MUG");
    expect(req.body).toEqual({ product: { price: 18 } });
  });
});

describe("magento/set-stock@1", () => {
  const input = { sku: "MUG", quantity: 5 };

  test("POST /rest/V1/inventory/source-items: what it sends and what it answers", async () => {
    const out = await setStock(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, setStockContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/V1/inventory/source-items");
    expect(req.body).toEqual({ sourceItems: [ { sku: "MUG", source_code: "default", quantity: 5, status: 1 } ] });
  });
});

describe("magento/ship-order@1", () => {
  const input = { orderId: "12", tracking: { carrier: "custom", title: "Correios", number: "BR1" }, notify: true };

  test("POST /rest/V1/order/12/ship: what it sends and what it answers", async () => {
    const out = await shipOrder(input as any, ctx());
    expect(out).toEqual({ status: "shipped", shipmentId: "3" } as any);
    fits(out, shipOrderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/V1/order/12/ship");
    expect(req.body).toEqual({ notify: true, tracks: [ { carrier_code: "custom", title: "Correios", track_number: "BR1" } ] });
  });

  test("a step that has started before sends nothing: maybe_shipped", async () => {
    const out = await shipOrder(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_shipped");
    fits(out, shipOrderContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listOrders, { status: "processing" }, listOrdersContract, "/rest/V1/orders"],
  [getProduct, { sku: "MUG/1" }, getProductContract, "/rest/V1/products/MUG%2F1"],
  [updateProduct, { sku: "MUG", price: 18 }, updateProductContract, "/rest/V1/products/MUG"],
  [setStock, { sku: "MUG", quantity: 5 }, setStockContract, "/rest/V1/inventory/source-items"],
  [shipOrder, { orderId: "12", tracking: { carrier: "custom", title: "Correios", number: "BR1" }, notify: true }, shipOrderContract, "/rest/V1/order/12/ship"],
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
    const e: any = await run(input, ctx({ connections: { magento: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
