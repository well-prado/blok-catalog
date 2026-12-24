// A fake WooCommerce on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/shop.ts   (prints its URL; bind it as the woocommerce connection's siteUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "woocommerce_rest_refused", message, data: { status } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/wp-json/wc/v3/orders/9", () => Response.json({ id: 9, number: "9", status: "processing", currency: "BRL", total: "50.00", date_created_gmt: "2026-12-01T00:00:00", customer_id: 0, billing: { email: "ana@example.com" }, shipping: {}, line_items: [{ product_id: 3, name: "Mug", quantity: 2, sku: "", total: "50.00" }], needs_payment: false })],
  ["POST", "/wp-json/wc/v3/orders", () => Response.json({ id: 9, number: "9", status: "processing", currency: "BRL", total: "50.00", date_created_gmt: "2026-12-01T00:00:00", customer_id: 0, billing: { email: "ana@example.com" }, shipping: {}, line_items: [{ product_id: 3, name: "Mug", quantity: 2, sku: "", total: "50.00" }], needs_payment: false })],
  ["POST", "/wp-json/wc/v3/orders/9/notes", () => Response.json({ id: 77 })],
  ["GET", "/wp-json/wc/v3/products", () => Response.json([{ id: 3, name: "Mug", sku: "M1", type: "simple", status: "publish", price: "25.00", regular_price: "25.00", sale_price: "", manage_stock: true, stock_quantity: 4, stock_status: "instock", permalink: "https://shop/mug", categories: [{ name: "Home" }], images: [{ src: "https://shop/m.png" }] }], { headers: { "x-wp-total": "11", "x-wp-totalpages": "2" } })],
  ["DELETE", "/wp-json/wc/v3/products/3", () => Response.json({ id: 3, name: "Mug", sku: "M1", type: "simple", status: "publish", price: "25.00", regular_price: "25.00", sale_price: "", manage_stock: true, stock_quantity: 4, stock_status: "instock", permalink: "https://shop/mug", categories: [{ name: "Home" }], images: [{ src: "https://shop/m.png" }] })],
  ["GET", "/wp-json/wc/v3/customers", () => Response.json([{ id: 5, email: "ana@example.com", first_name: "Ana", username: "ana", date_created_gmt: "2026-12-01T00:00:00", is_paying_customer: true, billing: {} }], { headers: { "x-wp-total": "11", "x-wp-totalpages": "2" } })],
  ["POST", "/wp-json/wc/v3/customers", () => Response.json({ id: 5 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS13b29jb21tZXJjZS1jb25zdW1lcmtleTpmYWtlLXdvb2NvbW1lcmNlLWNvbnN1bWVyc2VjcmV0";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake WooCommerce on ${startFake().url}`);
