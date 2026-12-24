// A fake Shopify on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the shopify connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const ORDER = { id: "gid://shopify/Order/1", name: "#1001", createdAt: "2026-12-01T00:00:00Z", email: "ada@example.com",
  displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED", totalPriceSet: { shopMoney: { amount: "19.90", currencyCode: "BRL" } },
  lineItems: { nodes: [{ title: "Mug", quantity: 2, sku: "MUG" }] } };
const PRODUCT = { id: "gid://shopify/Product/1", title: "Mug", handle: "mug", status: "ACTIVE", totalInventory: 5, variants: { nodes: [{ id: "gid://shopify/ProductVariant/1", sku: "MUG", price: "9.95" }] } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/admin/api/*/graphql.json", (req) => {
    const q = String(req.body?.query);
    if (q.includes("orders(")) return Response.json({ data: { orders: { nodes: [ORDER], pageInfo: { hasNextPage: true, endCursor: "c2" } } } });
    if (q.includes("products(")) return Response.json({ data: { products: { nodes: [PRODUCT], pageInfo: { hasNextPage: false, endCursor: "c1" } } } });
    if (q.includes("tagsAdd")) return Response.json({ data: { tagsAdd: { node: { id: ORDER.id }, userErrors: [] } } });
    return Response.json({ data: { shop: { name: "Blok" } } });
  }],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-shopify-access-token") === "fake-shopify-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Shopify on ${startFake().url}`);
