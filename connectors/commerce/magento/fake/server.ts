// A fake Adobe Commerce (Magento) on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the magento connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, parameters: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/rest/V1/orders", () => Response.json({ items: [{ entity_id: 12, increment_id: "000000012", status: "processing", state: "processing", customer_email: "ada@example.com", customer_firstname: "Ada", customer_lastname: "Lovelace", grand_total: 32, order_currency_code: "USD", created_at: "2026-01-01 00:00:00", items: [{ item_id: 20, sku: "MUG", name: "Mug", qty_ordered: 2, price: 16 }] }], search_criteria: {}, total_count: 1 })],
  ["GET", "/rest/V1/products/MUG%2F1", () => Response.json({ id: 9, sku: "MUG/1", name: "Mug", price: 16, status: 1, visibility: 4, type_id: "simple", custom_attributes: [{ attribute_code: "color", value: "5" }] })],
  ["PUT", "/rest/V1/products/MUG", () => Response.json({ id: 9, sku: "MUG", name: "Mug", price: 18 })],
  ["POST", "/rest/V1/inventory/source-items", () => Response.json([])],
  ["POST", "/rest/V1/order/12/ship", () => Response.json("3")],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-magento-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Adobe Commerce (Magento) on ${startFake().url}`);
