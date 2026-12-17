// A fake Stripe API (customers, payment intents, refunds) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the stripe connection's apiBase and secretKey)
// Answers follow Stripe's documented shapes: form-encoded requests, objects with `id`/`object`, errors as
// {error: {type, code?, decline_code?, message, param?}}. Idempotency-Key works as documented: the same key and the same
// parameters replay the first answer (Idempotent-Replayed: true), the same key with other parameters is a 400
// idempotency_error. A test scripts what the fake cannot do by itself: 409, 429, 5xx, a dropped connection.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "sk_test_fake_catalog_key";
export const FAKE_CREATED = 1_700_000_000;
// Stripe's test payment methods: one that succeeds, one that is declined.
export const PM_OK = "pm_card_visa";
export const PM_DECLINED = "pm_card_chargeDeclined";

type Obj = Record<string, any>;
const MINIMUM: Record<string, number> = { usd: 50, eur: 50, brl: 50, gbp: 30 }; // minor units (Stripe's minimum charge table)

const error = (status: number, e: Obj) => Response.json({ error: { type: "invalid_request_error", ...e } }, { status });
const missing = (param: string, what: string, id: string) =>
  error(400, { code: "resource_missing", param, message: `No such ${what}: '${id}'` });
// The client's fetch rejects with ECONNRESET after the fake has acted: the answer is lost.
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

// Form fields, nested keys kept as Stripe writes them: {"metadata[order]": "42"} becomes {metadata: {order: "42"}}.
function fields(body: unknown): Obj {
  const out: Obj = {};
  for (const [k, v] of new URLSearchParams(typeof body === "string" ? body : "")) {
    const [, head, sub] = /^([^[]+)(?:\[([^\]]+)\])?$/.exec(k) ?? [];
    if (!head) continue;
    if (sub) (out[head] ??= {})[sub] = v;
    else out[head] = v;
  }
  return out;
}

export function startFakeStripe() {
  let seq = 0;
  let loseNext = false;
  const customers = new Map<string, Obj>();
  const intents = new Map<string, Obj>();
  const charges = new Map<string, Obj & { refunded: number }>();
  const refunds = new Map<string, Obj>();
  const idempotent = new Map<string, { request: string; status: number; body: Obj }>();
  const id = (prefix: string) => `${prefix}_fake${String(++seq).padStart(6, "0")}`;

  function createCustomer(f: Obj) {
    const c = { id: id("cus"), object: "customer", created: FAKE_CREATED, livemode: false, email: f.email ?? null, name: f.name ?? null, phone: f.phone ?? null, description: f.description ?? null, metadata: f.metadata ?? {} };
    customers.set(c.id, c);
    return Response.json(c);
  }

  function createIntent(f: Obj) {
    if (f.amount === undefined) return error(400, { code: "parameter_missing", param: "amount", message: "Missing required param: amount." });
    if (!f.currency) return error(400, { code: "parameter_missing", param: "currency", message: "Missing required param: currency." });
    const amount = Number(f.amount);
    if (!Number.isInteger(amount)) return error(400, { code: "parameter_invalid_integer", param: "amount", message: "Invalid integer: " + f.amount });
    const currency = String(f.currency).toLowerCase();
    if (amount < (MINIMUM[currency] ?? 50))
      return error(400, { code: "amount_too_small", param: "amount", message: `Amount must be at least ${MINIMUM[currency] ?? 50} ${currency} minor units` });
    if (f.customer && !customers.has(f.customer)) return missing("customer", "customer", f.customer);
    const pi = id("pi");
    const intent = {
      id: pi, object: "payment_intent", amount, currency, status: "requires_payment_method", client_secret: `${pi}_secret_fake`,
      customer: f.customer ?? null, description: f.description ?? null, metadata: f.metadata ?? {}, created: FAKE_CREATED, livemode: false,
      automatic_payment_methods: f.automatic_payment_methods ? { enabled: f.automatic_payment_methods.enabled === "true" } : null,
      latest_charge: null as string | null,
    };
    intents.set(pi, intent);
    return Response.json(intent);
  }

  // Confirms with one of Stripe's test payment methods: pm_card_visa succeeds, pm_card_chargeDeclined is a 402.
  function confirm(pi: string, f: Obj) {
    const intent = intents.get(pi);
    if (!intent) return error(404, { code: "resource_missing", message: `No such payment_intent: '${pi}'` });
    if (f.payment_method === PM_DECLINED)
      return error(402, { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." });
    if (f.payment_method !== PM_OK) return missing("payment_method", "PaymentMethod", String(f.payment_method));
    const charge = { id: id("ch"), object: "charge", amount: intent.amount, currency: intent.currency, payment_intent: pi, refunded: 0 };
    charges.set(charge.id, charge);
    Object.assign(intent, { status: "succeeded", latest_charge: charge.id });
    return Response.json(intent);
  }

  function refund(f: Obj) {
    let charge: (Obj & { refunded: number }) | undefined;
    if (f.payment_intent) {
      const intent = intents.get(f.payment_intent);
      if (!intent) return missing("payment_intent", "payment_intent", f.payment_intent);
      charge = intent.latest_charge ? charges.get(intent.latest_charge) : undefined;
      if (!charge) return error(400, { message: `This PaymentIntent (${f.payment_intent}) does not have a successful charge to refund.` });
    } else if (f.charge) {
      charge = charges.get(f.charge);
      if (!charge) return missing("charge", "charge", f.charge);
    } else return error(400, { code: "parameter_missing", message: "One of the following params should be provided for this request: payment_intent or charge." });
    const left = charge.amount - charge.refunded;
    if (left === 0) return error(400, { code: "charge_already_refunded", message: `Charge ${charge.id} has already been refunded.` });
    const amount = f.amount === undefined ? left : Number(f.amount);
    if (amount > left) return error(400, { code: "amount_too_large", param: "amount", message: `Refund amount (${amount}) is greater than unrefunded amount on charge (${left})` });
    charge.refunded += amount;
    const r = { id: id("re"), object: "refund", amount, currency: charge.currency, status: "succeeded", charge: charge.id, payment_intent: charge.payment_intent, reason: f.reason ?? null, metadata: f.metadata ?? {}, created: FAKE_CREATED };
    refunds.set(r.id, r);
    return Response.json(r);
  }

  function route(req: Recorded, f: Obj): Response {
    if (req.method !== "POST") return error(404, { message: `Unrecognized request URL (${req.method}: ${req.path}).` });
    if (req.path === "/v1/customers") return createCustomer(f);
    if (req.path === "/v1/payment_intents") return createIntent(f);
    if (req.path === "/v1/refunds") return refund(f);
    const m = /^\/v1\/payment_intents\/([^/]+)\/confirm$/.exec(req.path);
    if (m) return confirm(m[1]!, f);
    return error(404, { message: `Unrecognized request URL (POST: ${req.path}).` });
  }

  const http = startFakeHttp(async (req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_KEY}`) {
      const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
      // Stripe masks the key it was given; the node must not pass even that on.
      return error(401, { message: `Invalid API Key provided: ${given.slice(0, 8)}${"*".repeat(8)}${given.slice(-4)}` });
    }
    const f = fields(req.body);
    const key = req.headers.get("idempotency-key");
    const request = `${req.method} ${req.path} ${new URLSearchParams(typeof req.body === "string" ? req.body : "").toString()}`;
    const seen = key ? idempotent.get(key) : undefined;
    let res: Response;
    if (seen && seen.request !== request) {
      res = error(400, { type: "idempotency_error", message: `Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than '${key}' if you meant to execute a different request.` });
    } else if (seen) {
      res = Response.json(seen.body, { status: seen.status, headers: { "idempotent-replayed": "true" } });
    } else {
      res = route(req, f);
      // Stripe saves the result of a request that executed; a 4xx validation error is not saved.
      if (key && (res.ok || res.status === 402)) idempotent.set(key, { request, status: res.status, body: await res.clone().json() });
    }
    if (loseNext) {
      loseNext = false;
      return dropped();
    }
    return res;
  });

  return {
    ...http,
    customers,
    intents,
    refunds,
    // The next request is carried out, then its answer is lost: the client sees a dropped connection.
    loseNextAnswer: () => void (loseNext = true),
    reset: () => {
      http.reset();
      for (const m of [customers, intents, charges, refunds, idempotent]) m.clear();
      loseNext = false;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeStripe();
  console.log(`fake Stripe on ${fake.url}  (secret key: ${FAKE_KEY})`);
}
