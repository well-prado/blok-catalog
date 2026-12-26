// A fake Paddle Billing API (transactions create and list, subscriptions get and cancel) on the shared fake-http kit,
// for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the paddle connection's apiBase and apiKey)
// Answers follow Paddle's documented shapes: {data, meta: {request_id, pagination?}}; errors as
// {error: {type, code, detail, documentation_url, errors?: [{field, message}]}, meta}. Totals are strings in the lowest
// denomination. Paddle takes no idempotency key: the same request twice makes two transactions, as the real one does.
// A test scripts what the fake cannot do by itself: a 429, a 5xx, a dropped connection.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "pdl_sdbx_apikey_fakecatalog";
export const PRICES: Record<string, { amount: number; currency: string }> = {
  pri_fakemonthly: { amount: 1000, currency: "USD" },
  pri_fakeseat: { amount: 500, currency: "USD" },
};
export const CUSTOMER = "ctm_fakecustomer1";
export const ADDRESS = "add_fakeaddress1";

type Obj = Record<string, any>;
const meta = () => ({ request_id: "fake-request-id" });
const problem = (status: number, code: string, detail: string, errors?: Obj[]) =>
  Response.json(
    { error: { type: "request_error", code, detail, documentation_url: `https://developer.paddle.com/errors/shared/${code}`, ...(errors ? { errors } : {}) }, meta: meta() },
    { status },
  );
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

export function startFakePaddle() {
  let seq = 0;
  let clock = Date.parse("2026-12-20T12:00:00Z");
  let loseNext = false;
  const transactions: Obj[] = [];
  const subscriptions = new Map<string, Obj>();
  const id = (prefix: string) => `${prefix}_fake${String(++seq).padStart(22, "0")}`;
  const now = () => new Date((clock += 1000)).toISOString();

  function createTransaction(b: Obj) {
    const items = b?.items;
    if (!Array.isArray(items) || !items.length) return problem(400, "bad_request", "Invalid request.", [{ field: "items", message: "items is required" }]);
    for (const [i, it] of items.entries()) {
      if (typeof it?.price_id !== "string") return problem(400, "bad_request", "Invalid request.", [{ field: `items[${i}].price_id`, message: "price_id is required" }]);
      if (!Number.isInteger(it.quantity) || it.quantity < 1) return problem(400, "bad_request", "Invalid request.", [{ field: `items[${i}].quantity`, message: "must be greater than or equal to 1" }]);
      if (!PRICES[it.price_id]) return problem(404, "not_found", `Entity ${it.price_id} not found`);
    }
    if (b.customer_id && b.customer_id !== CUSTOMER) return problem(404, "not_found", `Entity ${b.customer_id} not found`);
    if (b.address_id && !b.customer_id) return problem(400, "bad_request", "Invalid request.", [{ field: "address_id", message: "customer_id is required with address_id" }]);
    const currency = b.currency_code ?? PRICES[items[0].price_id]!.currency;
    const total = items.reduce((n: number, it: Obj) => n + PRICES[it.price_id]!.amount * it.quantity, 0);
    const txn = id("txn");
    const t = {
      id: txn,
      status: b.customer_id && b.address_id ? "ready" : "draft",
      customer_id: b.customer_id ?? null,
      address_id: b.address_id ?? null,
      currency_code: currency,
      collection_mode: "automatic",
      custom_data: b.custom_data ?? null,
      discount_id: b.discount_id ?? null,
      items: items.map((it: Obj) => ({ price: { id: it.price_id }, quantity: it.quantity })),
      details: { totals: { subtotal: String(total), tax: "0", discount: "0", total: String(total), grand_total: String(total), currency_code: currency } },
      checkout: { url: `${b.checkout?.url ?? "https://shop.example/pay"}?_ptxn=${txn}` },
      created_at: now(),
    };
    transactions.push(t);
    return Response.json({ data: t, meta: meta() }, { status: 201 });
  }

  function listTransactions(q: URLSearchParams) {
    if (q.get("order_by") !== "created_at[DESC]") return problem(400, "bad_request", "order_by must be created_at[DESC] in this fake");
    const perPage = Number(q.get("per_page") ?? 50);
    let list = [...transactions].reverse();
    const customer = q.get("customer_id");
    if (customer) list = list.filter((t) => t.customer_id === customer);
    const after = q.get("after");
    if (after) list = list.slice(list.findIndex((t) => t.id === after) + 1);
    const page = list.slice(0, perPage);
    const has_more = list.length > perPage;
    return Response.json({ data: page, meta: { ...meta(), pagination: { per_page: perPage, next: has_more ? `https://api.paddle.com/transactions?after=${page.at(-1)!.id}` : null, has_more, estimated_total: list.length } } });
  }

  function cancel(sub: Obj, b: Obj) {
    const from = b?.effective_from ?? "next_billing_period";
    if (!["next_billing_period", "immediately"].includes(from)) return problem(400, "bad_request", "Invalid request.", [{ field: "effective_from", message: "invalid value" }]);
    if (sub.status === "canceled") return problem(400, "subscription_update_when_canceled", "Cannot update a subscription that is canceled.");
    if (from === "immediately") Object.assign(sub, { status: "canceled", canceled_at: now(), scheduled_change: null, next_billed_at: null, current_billing_period: null });
    else {
      if (sub.scheduled_change) return problem(400, "subscription_locked_pending_changes", "Subscription has pending scheduled changes.");
      sub.scheduled_change = { action: "cancel", effective_at: sub.next_billed_at, resume_at: null };
    }
    sub.updated_at = now();
    return Response.json({ data: sub, meta: meta() });
  }

  function route(req: Recorded): Response {
    if (req.path === "/transactions" && req.method === "POST") return createTransaction(req.body);
    if (req.path === "/transactions" && req.method === "GET") return listTransactions(req.query);
    let m = /^\/subscriptions\/([^/]+)$/.exec(req.path);
    if (m && req.method === "GET") {
      const sub = subscriptions.get(m[1]!);
      return sub ? Response.json({ data: sub, meta: meta() }) : problem(404, "not_found", `Entity ${m[1]} not found`);
    }
    m = /^\/subscriptions\/([^/]+)\/cancel$/.exec(req.path);
    if (m && req.method === "POST") {
      const sub = subscriptions.get(m[1]!);
      return sub ? cancel(sub, req.body) : problem(404, "not_found", `Entity ${m[1]} not found`);
    }
    return problem(404, "not_found", `Path ${req.path} not found`);
  }

  const http = startFakeHttp(async (req) => {
    const auth = req.headers.get("authorization");
    if (!auth) return problem(401, "authentication_missing", "Authentication header not included in the request.");
    if (auth !== `Bearer ${FAKE_KEY}`) return problem(403, "authentication_malformed", "Authentication header included, but incorrectly formatted.");
    const res = route(req);
    if (loseNext) {
      loseNext = false;
      return dropped();
    }
    return res;
  });

  return {
    ...http,
    transactions,
    subscriptions,
    // An active subscription, as Paddle answers it.
    addSubscription: (over: Obj = {}) => {
      const sub = {
        id: id("sub"),
        status: "active",
        customer_id: CUSTOMER,
        address_id: ADDRESS,
        currency_code: "USD",
        created_at: "2026-11-20T12:00:00Z",
        updated_at: "2026-11-20T12:00:00Z",
        started_at: "2026-11-20T12:00:00Z",
        first_billed_at: "2026-11-20T12:00:00Z",
        next_billed_at: "2027-01-20T12:00:00Z",
        canceled_at: null,
        paused_at: null,
        collection_mode: "automatic",
        current_billing_period: { starts_at: "2026-12-20T12:00:00Z", ends_at: "2027-01-20T12:00:00Z" },
        billing_cycle: { interval: "month", frequency: 1 },
        scheduled_change: null,
        items: [{ status: "active", quantity: 1, recurring: true, price: { id: "pri_fakemonthly" } }],
        custom_data: null,
        ...over,
      };
      subscriptions.set(sub.id, sub);
      return sub;
    },
    // The next request is carried out, then its answer is lost: the client sees a dropped connection.
    loseNextAnswer: () => void (loseNext = true),
    reset: () => {
      http.reset();
      transactions.length = 0;
      subscriptions.clear();
      loseNext = false;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakePaddle();
  console.log(`fake Paddle on ${fake.url}  (apiKey: ${FAKE_KEY}; prices: ${Object.keys(PRICES).join(", ")}; customer ${CUSTOMER}, address ${ADDRESS})`);
}
