// A fake WooCommerce on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the woocommerce connection's siteUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const ORDER = { id: 727, number: "727", status: "processing", currency: "BRL", total: "29.35", date_created_gmt: "2026-12-01T00:00:00", customer_id: 3, billing: { email: "ada@example.com" }, line_items: [{ name: "Mug", quantity: 2, sku: "MUG", total: "19.90" }] };
const PRODUCT = { id: 794, name: "Mug", sku: "MUG", permalink: "https://shop.example.com/product/mug/" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "woocommerce_rest_refused", message, data: { status } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/wp-json/wc/v3/orders", () => Response.json([ORDER], { headers: { "x-wp-total": "41", "x-wp-totalpages": "3" } })],
  ["PUT", "/wp-json/wc/v3/orders/727", () => Response.json({ ...ORDER, status: "completed" })],
  ["POST", "/wp-json/wc/v3/products", () => Response.json(PRODUCT, { status: 201 })],
  ["PUT", "/wp-json/wc/v3/products/794", () => Response.json(PRODUCT)],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === `Basic ${btoa("fake-woocommerce-consumerkey:fake-woocommerce-consumersecret")}`;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake WooCommerce on ${startFake().url}`);
