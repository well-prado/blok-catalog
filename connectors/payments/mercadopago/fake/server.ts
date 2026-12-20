// A fake Mercado Pago API (payments, refunds, Checkout Pro preferences) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and token: bind them as the mercadopago
// connection's apiBase and accessToken).
// Answers follow Mercado Pago's documented shapes: a payment object, a refund object, a preference object, and errors as
// {message, error, status, cause: [{code, description}]}. X-Idempotency-Key is honoured as Mercado Pago does: the same
// key with the same body answers the payment it made; the same key with another body is a 409.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "TEST-fake-mercadopago-token";
export const REJECT_TOKEN = "card-rejected"; // a card token the fake declines (201, status rejected)
export const FAKE_NOW = "2026-12-20T10:00:00.000-03:00";

const refuse = (status: number, message: string, error = "bad_request", cause: { code: number | string; description: string }[] = []) =>
  Response.json({ message, error, status, cause }, { status });

export function startFakeMercadoPago() {
  let nextId = 1_000_000_001;
  let nextRefund = 5_000_001;
  let nextPref = 1;
  const payments = new Map<string, any>();
  const byKey = new Map<string, { body: string; answer: any; status: number }>();

  // The same key and body answer the first answer; another body with that key is a conflict.
  const keyed = (req: { headers: Headers; body: any; path: string }, make: () => { status: number; answer: any } | Response) => {
    const key = req.headers.get("x-idempotency-key");
    const body = `${req.path} ${JSON.stringify(req.body)}`;
    if (key) {
      const seen = byKey.get(key);
      if (seen) return seen.body === body ? Response.json(seen.answer, { status: seen.status }) : refuse(409, "idempotency key already used with another request", "conflict");
    }
    const made = make();
    if (made instanceof Response) return made;
    if (key) byKey.set(key, { body, ...made });
    return Response.json(made.answer, { status: made.status });
  };

  function createPayment(b: any) {
    if (typeof b?.transaction_amount !== "number" || !(b.transaction_amount > 0))
      return refuse(400, "Invalid transaction_amount", "bad_request", [{ code: 4037, description: "Invalid transaction_amount" }]);
    if (!b?.payer?.email) return refuse(400, "payer.email must be a valid email", "bad_request", [{ code: 4050, description: "payer.email must be a valid email" }]);
    const method = String(b.payment_method_id ?? "");
    const id = nextId++;
    const p: any = {
      id,
      status: "pending",
      status_detail: "pending_waiting_transfer",
      transaction_amount: b.transaction_amount,
      currency_id: "BRL",
      payment_method_id: method,
      date_created: FAKE_NOW,
      date_of_expiration: b.date_of_expiration ?? null,
      external_reference: b.external_reference ?? null,
      description: b.description ?? null,
      installments: b.installments ?? 1,
      transaction_amount_refunded: 0,
      transaction_details: {},
      point_of_interaction: {},
    };
    if (method === "pix") {
      p.payment_type_id = "bank_transfer";
      p.date_of_expiration ??= "2026-12-21T10:00:00.000-03:00";
      p.point_of_interaction = {
        type: "PIX",
        transaction_data: { qr_code: `00020126pix-${id}`, qr_code_base64: `iVBORpix${id}`, ticket_url: `https://www.mercadopago.com.br/payments/${id}/ticket` },
      };
    } else if (method.startsWith("bol")) {
      p.payment_type_id = "ticket";
      p.status_detail = "pending_waiting_payment";
      p.barcode = { content: `23791${id}` };
      p.transaction_details = { digitable_line: `23790.00009 ${id}`, external_resource_url: `https://www.mercadopago.com.br/payments/${id}/ticket?caller_id=1` };
    } else {
      if (!b.token) return refuse(400, "token is required for card payments", "bad_request", [{ code: 2006, description: "Card Token not found" }]);
      p.payment_type_id = "credit_card";
      const declined = b.token === REJECT_TOKEN;
      p.status = declined ? "rejected" : "approved";
      p.status_detail = declined ? "cc_rejected_insufficient_amount" : "accredited";
    }
    payments.set(String(id), p);
    return { status: 201, answer: p };
  }

  function refund(id: string, b: any) {
    const p = payments.get(id);
    if (!p) return refuse(404, "Payment not found", "not_found", [{ code: 2000, description: "Payment not found" }]);
    if (p.status !== "approved") return refuse(400, "Payment not refundable in its status", "bad_request", [{ code: 2063, description: "The action requested is not valid for the current payment state" }]);
    const left = Math.round((p.transaction_amount - p.transaction_amount_refunded) * 100);
    const amount = b?.amount === undefined ? left : Math.round(b.amount * 100);
    if (amount > left) return refuse(400, "Invalid refund amount", "bad_request", [{ code: 4040, description: "amount exceeds the payment's" }]);
    p.transaction_amount_refunded = (Math.round(p.transaction_amount_refunded * 100) + amount) / 100;
    if (amount === left) {
      p.status = "refunded";
      p.status_detail = "refunded";
    } else p.status_detail = "partially_refunded";
    const r = { id: nextRefund++, payment_id: Number(id), amount: amount / 100, status: "approved", date_created: FAKE_NOW };
    return { status: 201, answer: r };
  }

  function preference(b: any) {
    if (!Array.isArray(b?.items) || !b.items.length) return refuse(400, "items needed", "invalid_items");
    const id = `123456-pref-${nextPref++}`;
    return {
      status: 201,
      answer: {
        id,
        init_point: `https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=${id}`,
        sandbox_init_point: `https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=${id}`,
        external_reference: b.external_reference ?? "",
        items: b.items,
        date_created: FAKE_NOW,
      },
    };
  }

  // loseNext(): the next write is done (the payment or refund is made) and its answer is lost on the way back.
  let lose = 0;
  const lost = () => new Response(new ReadableStream({ pull: (c) => c.error() }));
  const answer = (res: Response) => {
    if (lose > 0 && res.status < 300) {
      lose--;
      return lost();
    }
    return res;
  };

  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return refuse(401, "invalid access token", "unauthorized");
    if (req.method === "POST" && req.path === "/v1/payments") return answer(keyed(req, () => createPayment(req.body)));
    if (req.method === "POST" && req.path === "/checkout/preferences") return keyed(req, () => preference(req.body));
    const refundPath = /^\/v1\/payments\/([^/]+)\/refunds$/.exec(req.path);
    if (req.method === "POST" && refundPath) return answer(keyed(req, () => refund(refundPath[1]!, req.body)));
    const getPath = /^\/v1\/payments\/([^/]+)$/.exec(req.path);
    if (req.method === "GET" && getPath) {
      const p = payments.get(getPath[1]!);
      return p ? Response.json(p) : refuse(404, "Payment not found", "not_found", [{ code: 2000, description: "Payment not found" }]);
    }
    return refuse(404, "resource not found", "not_found");
  });
  // Forgets requests, scripted answers, payments and idempotency keys: each test starts from an empty account.
  const reset = () => {
    fake.reset();
    payments.clear();
    byKey.clear();
    lose = 0;
  };
  return { ...fake, reset, payments, loseNext: () => void lose++ };
}

if (import.meta.main) {
  const fake = startFakeMercadoPago();
  console.log(`fake Mercado Pago on ${fake.url}  (accessToken: ${FAKE_TOKEN})`);
}
