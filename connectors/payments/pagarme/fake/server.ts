// A fake Pagar.me API v5 (orders, charges) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the pagarme connection's apiBase and secretKey)
// Answers follow Pagar.me's documented shapes (docs.pagar.me/reference, 2026-12): Basic auth with the secret key as the
// user and an empty password; amounts in cents; an order with its charges[] and each charge's last_transaction (Pix
// qr_code/qr_code_url/expires_at, boleto line/url/pdf/barcode); lists as {data, paging}; errors as
// {message, errors: {"<field path>": ["..."]}}. A refused card is an HTTP 200 order with status failed, its charge failed
// and the transaction not_authorized. A repeated Idempotency-Key answers the first answer again without acting.
// A test scripts what the fake cannot do by itself: 429, a 5xx, a dropped connection; loseNextAnswer() acts, then drops.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "sk_test_fake_catalog_key";
export const FAKE_NOW = "2026-12-17T13:00:00Z";
export const CARD_OK = "token_fake_ok"; // a card token that charges
export const CARD_DECLINED = "token_fake_declined"; // one the issuer refuses

type Obj = Record<string, any>;
const invalid = (errors: Record<string, string[]>) => Response.json({ message: "The request is invalid.", errors }, { status: 422 });
const notFound = (what: string) => Response.json({ message: `${what} not found.` }, { status: 404 });
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

export function startFakePagarme() {
  let seq = 0;
  let loseNext = 0;
  const orders = new Map<string, Obj>();
  const charges = new Map<string, Obj>();
  const replays = new Map<string, { status: number; body: unknown }>();
  const id = (prefix: string) => `${prefix}_fake${String(++seq).padStart(10, "0")}`;

  function validate(b: Obj): Record<string, string[]> {
    const errors: Record<string, string[]> = {};
    const c = b.customer ?? {};
    if (!Array.isArray(b.items) || !b.items.length) errors["order.items"] = ["The items field is required."];
    if (!c.name) errors["order.customer.name"] = ["The name field is required."];
    if (!c.email) errors["order.customer.email"] = ["The email field is required."];
    const p = b.payments?.[0];
    if (!p) errors["order.payments"] = ["The payments field is required."];
    else if (!Number.isInteger(p.amount) || p.amount < 1) errors["order.payments[0].amount"] = ["The field amount must be greater than 0."];
    else if (p.payment_method === "pix" && (!c.document || !c.phones?.mobile_phone)) errors["order.customer"] = ["Document and phones are required for pix."];
    else if (p.payment_method === "boleto" && (!c.document || !c.address)) errors["order.customer"] = ["Document and address are required for boleto."];
    else if (p.payment_method === "credit_card" && !p.credit_card?.card_token) errors["order.payments[0].credit_card.card"] = ["The card field is required."];
    else if (!["pix", "boleto", "credit_card"].includes(p.payment_method)) errors["order.payments[0].payment_method"] = ["Invalid payment method."];
    return errors;
  }

  function createOrder(b: Obj) {
    const errors = validate(b);
    if (Object.keys(errors).length) return invalid(errors);
    const p = b.payments[0];
    const oid = id("or");
    const cid = id("ch");
    const customer = { id: id("cus"), ...b.customer };
    let status = "pending";
    let lt: Obj = { id: id("tran"), transaction_type: p.payment_method, amount: p.amount, status: "waiting_payment", created_at: FAKE_NOW };
    if (p.payment_method === "pix") {
      const expires = new Date(Date.parse(FAKE_NOW) + (p.pix.expires_in ?? 3600) * 1000).toISOString().replace(".000Z", "Z");
      lt = { ...lt, qr_code: `00020101021226820014br.gov.bcb.pix${cid}5204000053039865802BR6304ABCD`, qr_code_url: `https://fake.pagar.me/pix/${cid}.png`, expires_at: expires };
    } else if (p.payment_method === "boleto") {
      lt = { ...lt, status: "generated", line: "34191090080012345678900123456789812340000001000", url: `https://fake.pagar.me/boleto/${cid}`, pdf: `https://fake.pagar.me/boleto/${cid}/pdf`, barcode: `https://fake.pagar.me/boleto/${cid}/barcode`, nosso_numero: "12345678", due_at: p.boleto?.due_at ?? null };
    } else {
      const ok = p.credit_card.card_token === CARD_OK;
      status = ok ? "paid" : "failed";
      lt = { ...lt, status: ok ? "captured" : "not_authorized", installments: p.credit_card.installments ?? 1, acquirer_message: ok ? "Transação aprovada com sucesso" : "Transação não autorizada", card: { brand: "Visa", last_four_digits: "4242" }, gateway_response: { code: ok ? "200" : "400", errors: [] } };
    }
    const charge: Obj = {
      id: cid, code: b.code ?? oid, amount: p.amount, paid_amount: status === "paid" ? p.amount : 0, canceled_amount: 0,
      status, currency: "BRL", payment_method: p.payment_method, created_at: FAKE_NOW, updated_at: FAKE_NOW,
      paid_at: status === "paid" ? FAKE_NOW : undefined, customer, last_transaction: lt, order: { id: oid },
    };
    charges.set(cid, charge);
    const order = { id: oid, code: b.code ?? oid, amount: p.amount, currency: "BRL", closed: b.closed ?? true, items: b.items, customer, status, created_at: FAKE_NOW, updated_at: FAKE_NOW, charges: [charge] };
    orders.set(oid, order);
    return Response.json(order);
  }

  function cancel(cid: string, b: Obj) {
    const c = charges.get(cid);
    if (!c) return notFound("Charge");
    if (c.status === "canceled" || c.status === "failed") return Response.json({ message: "Charge can not be canceled." }, { status: 400 });
    const left = c.amount - c.canceled_amount;
    const amount = b?.amount ?? left;
    if (!Number.isInteger(amount) || amount < 1 || amount > left)
      return invalid({ amount: ["The amount must be less than or equal to the amount available to cancel."] });
    c.canceled_amount += amount;
    c.updated_at = FAKE_NOW;
    if (c.canceled_amount >= c.amount) c.status = "canceled";
    c.last_transaction = { ...c.last_transaction, id: id("tran"), transaction_type: c.payment_method, amount, status: c.paid_amount ? (c.payment_method === "pix" ? "pending_refund" : "refunded") : "canceled", created_at: FAKE_NOW };
    return Response.json(c);
  }

  function route(req: Recorded): Response {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const [, what, oid] = /^\/core\/v5\/(orders|charges)(?:\/([^/]+))?$/.exec(req.path) ?? [];
    if (what === "orders" && !oid && req.method === "POST") return createOrder(b);
    if (what === "orders" && !oid && req.method === "GET") {
      const code = req.query.get("code");
      const size = Math.min(Number(req.query.get("size") ?? 10), 30);
      const data = [...orders.values()].filter((o) => code === null || o.code === code).slice(0, size);
      return Response.json({ data, paging: { total: data.length } });
    }
    if (what === "orders" && oid && req.method === "GET") return orders.has(oid) ? Response.json(orders.get(oid)) : notFound("Order");
    if (what === "charges" && oid && req.method === "GET") return charges.has(oid) ? Response.json(charges.get(oid)) : notFound("Charge");
    if (what === "charges" && oid && req.method === "DELETE") return cancel(oid, b);
    return notFound("Resource");
  }

  const http = startFakeHttp(async (req) => {
    // The payer pays a Pix or boleto charge (no key: this stands for the payer, not Pagar.me's API).
    const paid = /^\/__fake\/charges\/([^/]+)\/pay$/.exec(req.path);
    if (paid) {
      const c = charges.get(paid[1]!);
      if (!c) return notFound("Charge");
      Object.assign(c, { status: "paid", paid_amount: c.amount, paid_at: FAKE_NOW });
      c.last_transaction.status = "paid";
      const o = orders.get(c.order.id);
      if (o) o.status = "paid";
      return Response.json(c);
    }
    if (req.headers.get("authorization") !== `Basic ${btoa(`${FAKE_KEY}:`)}`)
      return Response.json({ message: "Authorization has been denied for this request." }, { status: 401 });
    const key = req.method !== "GET" ? req.headers.get("idempotency-key") : null;
    let res: Response;
    const seen = key ? replays.get(`${req.method} ${req.path} ${key}`) : undefined;
    if (seen) res = Response.json(seen.body, { status: seen.status });
    else {
      res = route(req);
      if (key) replays.set(`${req.method} ${req.path} ${key}`, { status: res.status, body: await res.clone().json() });
    }
    if (loseNext > 0) {
      loseNext--;
      return dropped();
    }
    return res;
  });

  return {
    ...http,
    orders,
    charges,
    // The next API requests are carried out (a repeated Idempotency-Key replays), then their answers are lost: the
    // client sees a dropped connection. Bun's fetch resends a DELETE once on a reused connection: lose 2 to see it fail.
    loseNextAnswer: (times = 1) => void (loseNext = times),
    pay: (cid: string) => fetch(`${http.url}/__fake/charges/${cid}/pay`, { method: "POST" }),
    reset: () => {
      http.reset();
      orders.clear();
      charges.clear();
      replays.clear();
      loseNext = 0;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakePagarme();
  console.log(`fake Pagar.me on ${fake.url}/core/v5  (secret key: ${FAKE_KEY})`);
}
