// A fake Stripe on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/billing.ts   (prints its URL; bind it as the stripe connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { type: "invalid_request_error", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/checkout/sessions", () => Response.json({ object: "checkout.session", id: "cs_1", url: "https://checkout.stripe.com/c/1", expires_at: 1800000000 })],
  ["GET", "/v1/customers", () => Response.json({ object: "list", data: [{ id: "cus_1", email: "ana@example.com", created: 1700000000 }], has_more: true })],
  ["POST", "/v1/subscriptions", () => Response.json({ object: "subscription", id: "sub_1", status: "active", customer: "cus_1", items: { data: [{ id: "si_1", price: { id: "price_1" }, quantity: 2, current_period_end: 1800000000 }] }, cancel_at_period_end: false, trial_end: null })],
  ["GET", "/v1/subscriptions/sub_1", () => Response.json({ object: "subscription", id: "sub_1", status: "active", customer: "cus_1", items: { data: [{ id: "si_1", price: { id: "price_1" }, quantity: 2, current_period_end: 1800000000 }] }, cancel_at_period_end: false, trial_end: null })],
  ["DELETE", "/v1/subscriptions/sub_1", () => Response.json({ object: "subscription", id: "sub_1", status: "active", customer: "cus_1", items: { data: [{ id: "si_1", price: { id: "price_1" }, quantity: 2, current_period_end: 1800000000 }] }, cancel_at_period_end: false, trial_end: null })],
  ["POST", "/v1/subscriptions/sub_1", () => Response.json({ object: "subscription", id: "sub_1", status: "active", customer: "cus_1", items: { data: [{ id: "si_1", price: { id: "price_1" }, quantity: 2, current_period_end: 1800000000 }] }, cancel_at_period_end: false, trial_end: null })],
  ["POST", "/v1/invoices", () => Response.json({ object: "invoice", id: "in_1", number: "A-1", status: "open", amount_due: 5000, currency: "brl", hosted_invoice_url: "https://invoice.stripe.com/i/1", invoice_pdf: null })],
  ["POST", "/v1/invoiceitems", () => Response.json({ object: "invoiceitem", id: "ii_1" })],
  ["POST", "/v1/invoices/in_1/finalize", () => Response.json({ object: "invoice", id: "in_1", number: "A-1", status: "open", amount_due: 5000, currency: "brl", hosted_invoice_url: "https://invoice.stripe.com/i/1", invoice_pdf: null })],
  ["POST", "/v1/invoices/in_1/send", () => Response.json({ object: "invoice", id: "in_1", number: "A-1", status: "open", amount_due: 5000, currency: "brl", hosted_invoice_url: "https://invoice.stripe.com/i/1", invoice_pdf: null })],
  ["GET", "/v1/invoices", () => Response.json({ object: "list", data: [{ object: "invoice", id: "in_1", number: "A-1", status: "open", amount_due: 5000, currency: "brl", hosted_invoice_url: "https://invoice.stripe.com/i/1", invoice_pdf: null }], has_more: true })],
  ["GET", "/v1/payment_intents/pi_1", () => Response.json({ object: "payment_intent", id: "pi_1", status: "succeeded", amount: 1000, amount_received: 1000, currency: "brl", customer: "cus_1", metadata: { order: "42" }, created: 1700000000 })],
  ["GET", "/v1/payment_intents", () => Response.json({ object: "list", data: [{ object: "payment_intent", id: "pi_1", status: "succeeded", amount: 1000, amount_received: 1000, currency: "brl", customer: "cus_1", metadata: { order: "42" }, created: 1700000000 }], has_more: true })],
  ["POST", "/v1/billing_portal/sessions", () => Response.json({ object: "billing_portal.session", id: "bps_1", url: "https://billing.stripe.com/p/1" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-stripe-secretkey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Stripe on ${startFake().url}`);
