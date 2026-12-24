// A fake Chargebee on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the chargebee connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, type: "invalid_request", api_error_code: "fake", http_status_code: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/customers", () => Response.json({ customer: { id: "c1", email: "ada@example.com" } })],
  ["POST", "/customers/c1/subscription_for_items", () => Response.json({ subscription: { id: "sub_1", customer_id: "c1", status: "active", currency_code: "USD", next_billing_at: 1769904000, current_term_end: 1769904000, subscription_items: [{ item_price_id: "pro-monthly", item_type: "plan", quantity: 1 }] }, customer: { id: "c1" }, invoice: { id: "INV-1" } })],
  ["POST", "/hosted_pages/checkout_new_for_items", () => Response.json({ hosted_page: { id: "h1", type: "checkout_new", url: "https://acme.chargebee.com/pages/v3/h1/", state: "created", expires_at: 1767236400 } })],
  ["POST", "/subscriptions/sub_1/cancel_for_items", () => Response.json({ subscription: { id: "sub_1", customer_id: "c1", status: "non_renewing", currency_code: "USD", next_billing_at: 1769904000, current_term_end: 1769904000, subscription_items: [{ item_price_id: "pro-monthly", item_type: "plan", quantity: 1 }] } })],
  ["GET", "/subscriptions", () => Response.json({ list: [{ subscription: { id: "sub_1", customer_id: "c1", status: "active", currency_code: "USD", next_billing_at: 1769904000, current_term_end: 1769904000, subscription_items: [{ item_price_id: "pro-monthly", item_type: "plan", quantity: 1 }] }, customer: { id: "c1" } }] })],
  ["GET", "/invoices", () => Response.json({ list: [{ invoice: { id: "INV-1", customer_id: "c1", subscription_id: "sub_1", status: "not_paid", currency_code: "USD", total: 2900, amount_due: 2900, date: 1767225600 } }], next_offset: "n2" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1jaGFyZ2ViZWUtYXBpa2V5Og==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Chargebee on ${startFake().url}`);
