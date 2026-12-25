// A fake PayPal REST API (OAuth2 token, Orders v2 create/capture, Payments v2 refund, webhook signature check) on the
// shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and credentials: bind them as the paypal connection's apiBase,
// clientId and clientSecret)
// Answers follow PayPal's documented shapes: the token as {access_token, token_type, expires_in}; errors as
// {name, message, debug_id, details: [{issue, description}]} (the token endpoint's as {error, error_description});
// PayPal-Request-Id replays the first answer of the same call type. A test scripts what the fake cannot do by itself:
// a 429, a 5xx, a dropped connection.
import { createHash } from "node:crypto";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_CLIENT_ID = "fake-client-id-catalog";
export const FAKE_CLIENT_SECRET = "fake-client-secret-catalog";
export const FAKE_WEBHOOK_ID = "WH-FAKE-CATALOG-0001";

// The fake's stand-in for PayPal's certificate signature: a digest of what PayPal signs (transmission id, time,
// webhook id and the event). The real one is an RSA signature that only PayPal checks, which is why the node asks it.
export function fakeTransmissionSig(transmissionId: string, transmissionTime: string, webhookId: string, event: unknown) {
  return createHash("sha256").update(`${transmissionId}|${transmissionTime}|${webhookId}|${JSON.stringify(event)}`).digest("base64");
}

type Obj = Record<string, any>;
const NO_DECIMALS = new Set(["JPY", "HUF", "TWD"]);

const fault = (status: number, name: string, message: string, issue?: string, description?: string) =>
  Response.json({ name, message, debug_id: "fakedebug01", details: issue ? [{ issue, description: description ?? issue }] : [] }, { status });
const unprocessable = (issue: string, description: string) =>
  fault(422, "UNPROCESSABLE_ENTITY", "The requested action could not be performed, semantically incorrect, or failed business validation.", issue, description);
const invalid = (issue: string, description: string) =>
  fault(400, "INVALID_REQUEST", "Request is not well-formed, syntactically incorrect, or violates schema.", issue, description);
const notFound = (what: string) =>
  fault(404, "RESOURCE_NOT_FOUND", "The specified resource does not exist.", "INVALID_RESOURCE_ID", `Specified resource ID does not exist: ${what}`);
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

const validAmount = (a: Obj | undefined) => {
  if (!a || typeof a.currency_code !== "string" || typeof a.value !== "string") return "MISSING_REQUIRED_PARAMETER";
  if (!/^\d+(\.\d+)?$/.test(a.value) || Number(a.value) <= 0) return "INVALID_PARAMETER_VALUE";
  const decimals = a.value.split(".")[1]?.length ?? 0;
  if (decimals > (NO_DECIMALS.has(a.currency_code) ? 0 : 2)) return "DECIMAL_PRECISION";
  return null;
};
// Minor units, to keep the fake's own refund arithmetic exact.
const minor = (a: Obj) => {
  const [whole, frac = ""] = String(a.value).split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
};
const fromMinor = (n: number, currency: string) =>
  NO_DECIMALS.has(currency) ? String(n / 100) : `${Math.trunc(n / 100)}.${String(n % 100).padStart(2, "0")}`;

export function startFakePayPal(opts: { tokenTtl?: number } = {}) {
  let seq = 0;
  let loseNext = false;
  let declineNext = false;
  let tokenTtl = opts.tokenTtl ?? 32400;
  const tokens = new Set<string>();
  const orders = new Map<string, Obj>();
  const captures = new Map<string, Obj & { refunded: number }>();
  const refunds = new Map<string, Obj>();
  const replays = new Map<string, { status: number; body: Obj }>();
  const id = (prefix: string) => `${prefix}${String(++seq).padStart(13, "0")}`;
  const link = (href: string, rel: string, method = "GET") => ({ href, rel, method });

  function token(req: Recorded) {
    const basic = "Basic " + Buffer.from(`${FAKE_CLIENT_ID}:${FAKE_CLIENT_SECRET}`).toString("base64");
    if (req.headers.get("authorization") !== basic)
      return Response.json({ error: "invalid_client", error_description: "Client Authentication failed" }, { status: 401 });
    if (new URLSearchParams(String(req.body ?? "")).get("grant_type") !== "client_credentials")
      return Response.json({ error: "unsupported_grant_type", error_description: "Grant Type is NULL" }, { status: 400 });
    const t = `A21AA_fake_token_${++seq}`;
    tokens.add(t);
    return Response.json({ scope: "https://uri.paypal.com/services/payments/payment", access_token: t, token_type: "Bearer", app_id: "APP-FAKE", expires_in: tokenTtl, nonce: "fake-nonce" });
  }

  function createOrder(b: Obj) {
    if (!["CAPTURE", "AUTHORIZE"].includes(b?.intent)) return invalid("MISSING_REQUIRED_PARAMETER", "intent");
    const unit = b.purchase_units?.[0];
    if (!unit) return invalid("MISSING_REQUIRED_PARAMETER", "purchase_units");
    const bad = validAmount(unit.amount);
    if (bad === "DECIMAL_PRECISION") return unprocessable(bad, "If the currency supports decimals, only two decimal place precision is supported.");
    if (bad) return invalid(bad, "purchase_units[0].amount");
    const oid = id("ORDER");
    const ctx = b.payment_source?.paypal?.experience_context;
    const status = ctx ? "PAYER_ACTION_REQUIRED" : "CREATED";
    const order = {
      id: oid,
      intent: b.intent,
      status,
      purchase_units: [{ reference_id: unit.reference_id ?? "default", amount: unit.amount, description: unit.description, custom_id: unit.custom_id, invoice_id: unit.invoice_id }],
      create_time: "2026-12-20T12:00:00Z",
      links: [
        link(`https://api.sandbox.paypal.com/v2/checkout/orders/${oid}`, "self"),
        ctx ? link(`https://www.sandbox.paypal.com/checkoutnow?token=${oid}`, "payer-action") : link(`https://www.sandbox.paypal.com/checkoutnow?token=${oid}`, "approve"),
        link(`https://api.sandbox.paypal.com/v2/checkout/orders/${oid}`, "update", "PATCH"),
        link(`https://api.sandbox.paypal.com/v2/checkout/orders/${oid}/capture`, "capture", "POST"),
      ],
    };
    orders.set(oid, order);
    return Response.json(order, { status: 201 });
  }

  function capture(oid: string) {
    const order = orders.get(oid);
    if (!order) return notFound(oid);
    if (order.status === "COMPLETED") return unprocessable("ORDER_ALREADY_CAPTURED", "Order already captured. If 'intent=CAPTURE' only one capture per order is allowed.");
    if (order.status !== "APPROVED") return unprocessable("ORDER_NOT_APPROVED", "Payer has not yet approved the Order for payment.");
    if (declineNext) {
      declineNext = false;
      return unprocessable("INSTRUMENT_DECLINED", "The instrument presented was either declined by the processor or bank, or it can't be used for this payment.");
    }
    const amount = order.purchase_units[0].amount;
    const cap = { id: id("CAP"), status: "COMPLETED", amount, final_capture: true, refunded: 0, order: oid, create_time: "2026-12-20T12:01:00Z" };
    captures.set(cap.id, cap);
    order.status = "COMPLETED";
    const { refunded: _r, order: _o, ...shown } = cap;
    return Response.json(
      { id: oid, status: "COMPLETED", payer: { payer_id: "FAKEPAYER1" }, purchase_units: [{ reference_id: order.purchase_units[0].reference_id, payments: { captures: [shown] } }] },
      { status: 201 },
    );
  }

  function showCapture(capId: string) {
    const cap = captures.get(capId);
    if (!cap) return notFound(capId);
    const { refunded: _r, order: _o, ...shown } = cap;
    return Response.json(shown);
  }

  function refund(capId: string, b: Obj) {
    const cap = captures.get(capId);
    if (!cap) return notFound(capId);
    const total = minor(cap.amount);
    const left = total - cap.refunded;
    if (left === 0) return unprocessable("CAPTURE_FULLY_REFUNDED", "The capture has already been fully refunded.");
    let amount = left;
    if (b?.amount) {
      const bad = validAmount(b.amount);
      if (bad) return bad === "DECIMAL_PRECISION" ? unprocessable(bad, "decimal precision") : invalid(bad, "amount");
      if (b.amount.currency_code !== cap.amount.currency_code) return unprocessable("REFUND_CURRENCY_MISMATCH", "Refund currency must be the same as the capture currency.");
      amount = minor(b.amount);
      if (amount > left) return unprocessable("REFUND_AMOUNT_EXCEEDED", "The refund amount must be less than or equal to the capture amount that has not yet been refunded.");
    }
    cap.refunded += amount;
    const r = {
      id: id("REF"),
      status: "COMPLETED",
      amount: { currency_code: cap.amount.currency_code, value: fromMinor(amount, cap.amount.currency_code) },
      note_to_payer: b?.note_to_payer,
      invoice_id: b?.invoice_id,
      create_time: "2026-12-20T12:02:00Z",
      links: [link(`https://api.sandbox.paypal.com/v2/payments/refunds/${capId}`, "self")],
    };
    refunds.set(r.id, r);
    return Response.json(r, { status: 201 });
  }

  function verify(b: Obj) {
    for (const k of ["auth_algo", "cert_url", "transmission_id", "transmission_sig", "transmission_time", "webhook_id", "webhook_event"])
      if (b?.[k] === undefined || b[k] === null || b[k] === "") return fault(400, "VALIDATION_ERROR", "Invalid request - see details", "MISSING_REQUIRED_PARAMETER", k);
    const ok = b.webhook_id === FAKE_WEBHOOK_ID && b.transmission_sig === fakeTransmissionSig(b.transmission_id, b.transmission_time, b.webhook_id, b.webhook_event);
    return Response.json({ verification_status: ok ? "SUCCESS" : "FAILURE" });
  }

  function route(req: Recorded): Response {
    const shown = /^\/v2\/payments\/captures\/([^/]+)$/.exec(req.path);
    if (shown && req.method === "GET") return showCapture(shown[1]!);
    if (req.method !== "POST") return notFound(req.path);
    if (req.path === "/v2/checkout/orders") return createOrder(req.body);
    if (req.path === "/v1/notifications/verify-webhook-signature") return verify(req.body);
    let m = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(req.path);
    if (m) return capture(m[1]!);
    m = /^\/v2\/payments\/captures\/([^/]+)\/refund$/.exec(req.path);
    if (m) return refund(m[1]!, req.body);
    return notFound(req.path);
  }

  const http = startFakeHttp(async (req) => {
    if (req.path === "/v1/oauth2/token") return token(req);
    const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!tokens.has(bearer)) return Response.json({ error: "invalid_token", error_description: "Access Token not found in cache" }, { status: 401 });
    const requestId = req.headers.get("paypal-request-id");
    const key = requestId ? `${req.path} ${requestId}` : null;
    const seen = key ? replays.get(key) : undefined;
    let res: Response;
    if (seen) res = Response.json(seen.body, { status: seen.status });
    else {
      res = route(req);
      if (key && res.ok) replays.set(key, { status: res.status, body: await res.clone().json() });
    }
    if (loseNext) {
      loseNext = false;
      return dropped();
    }
    return res;
  });

  return {
    ...http,
    orders,
    captures,
    refunds,
    // The buyer approves the order on PayPal (the approve link).
    approve: (orderId: string) => void (orders.get(orderId)!.status = "APPROVED"),
    // Every token issued so far stops working, as an expired one does.
    expireTokens: () => tokens.clear(),
    setTokenTtl: (s: number) => void (tokenTtl = s),
    declineNextCapture: () => void (declineNext = true),
    // The next request is carried out, then its answer is lost: the client sees a dropped connection.
    loseNextAnswer: () => void (loseNext = true),
    reset: () => {
      http.reset();
      for (const m of [orders, captures, refunds, replays]) m.clear();
      tokens.clear();
      loseNext = declineNext = false;
      tokenTtl = opts.tokenTtl ?? 32400;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakePayPal();
  console.log(`fake PayPal on ${fake.url}  (clientId: ${FAKE_CLIENT_ID}, clientSecret: ${FAKE_CLIENT_SECRET}, webhookId: ${FAKE_WEBHOOK_ID})`);
}
