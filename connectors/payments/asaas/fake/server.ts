// A fake Asaas API v3 (customers, payments, refunds) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the asaas connection's apiBase and apiKey)
// Answers follow Asaas's shapes: the key in the access_token header, values in reais (decimal), lists as
// {object: "list", hasMore, totalCount, limit, offset, data}, errors as {errors: [{code, description}]}, a 404 with an
// empty body. Where the sandbox was seen to differ from the docs (2026-12, the owner's HybridPay notes) it answers as seen.
// A test scripts what the fake cannot do by itself: 429, a 5xx, a dropped connection; loseNextAnswer() acts, then drops.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "$aact_fake_catalog_key";
export const FAKE_TODAY = "2026-12-17";
export const CARD_OK = "tok_fake_ok"; // a card token that charges
export const CARD_DECLINED = "tok_fake_declined"; // one the issuer refuses

type Obj = Record<string, any>;
// A charge's Pix copia e cola and QR image in the fake: not a valid BR Code, but each charge's own.
export const fakePixPayload = (pid: string) => `00020101021226820014br.gov.bcb.pix2560fake.asaas.test/qr/${pid}5204000053039865802BR6304FAKE`;
export const fakePixImage = (pid: string) => Buffer.from(`PNG-FAKE-${pid}`).toString("base64");
const refuse = (status: number, code: string, description: string) => Response.json({ errors: [{ code, description }] }, { status });
const notFound = () => new Response(null, { status: 404 }); // seen: GET of an unknown id is a 404 with no body
const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

function page(all: Obj[], q: URLSearchParams) {
  const offset = Number(q.get("offset") ?? 0);
  const limit = Math.min(Number(q.get("limit") ?? 10), 100);
  return Response.json({ object: "list", hasMore: offset + limit < all.length, totalCount: all.length, limit, offset, data: all.slice(offset, offset + limit) });
}
const filtered = (all: Iterable<Obj>, q: URLSearchParams, keys: string[]) =>
  [...all].filter((x) => !x.deleted && keys.every((k) => q.get(k) === null || x[k] === q.get(k))).reverse(); // newest first

export function startFakeAsaas() {
  let seq = 0;
  let loseNext = false;
  let refundTooSoon = 0;
  const customers = new Map<string, Obj>();
  const payments = new Map<string, Obj>();
  const id = (prefix: string) => `${prefix}_${String(++seq).padStart(12, "0")}`;

  function createCustomer(b: Obj) {
    if (!b.name) return refuse(400, "invalid_name", "O nome do cliente deve ser informado.");
    const cpfCnpj = String(b.cpfCnpj ?? "").replace(/\D/g, "");
    if (cpfCnpj.length !== 11 && cpfCnpj.length !== 14) return refuse(400, "invalid_cpfCnpj", "O CPF/CNPJ informado é inválido.");
    const c = { object: "customer", id: id("cus"), dateCreated: FAKE_TODAY, name: b.name, cpfCnpj, email: b.email ?? null, mobilePhone: b.mobilePhone ?? null, externalReference: b.externalReference ?? null, notificationDisabled: !!b.notificationDisabled, deleted: false };
    customers.set(c.id, c);
    return Response.json(c);
  }

  function createPayment(b: Obj) {
    if (!b.customer || !customers.has(b.customer)) return refuse(400, "invalid_customer", "Cliente inválido ou não informado.");
    if (!(Number(b.value) > 0)) return refuse(400, "invalid_value", "O valor da cobrança deve ser informado.");
    if (!b.dueDate) return refuse(400, "invalid_dueDate", "A data de vencimento deve ser informada.");
    if (b.dueDate < FAKE_TODAY) return refuse(400, "invalid_dueDate", "Não é permitido data de vencimento inferior a hoje."); // seen
    if (Number(b.value) < 5) return refuse(400, "invalid_value", "O valor mínimo de uma cobrança é R$ 5,00."); // seen: R$ 5,00 is the least
    if (!["PIX", "BOLETO", "CREDIT_CARD"].includes(b.billingType)) return refuse(400, "invalid_billingType", "Forma de pagamento inválida.");
    const card = b.billingType === "CREDIT_CARD";
    if (card) {
      if (!b.creditCardToken) return refuse(400, "invalid_creditCard", "Informe os dados do cartão de crédito.");
      if (!b.remoteIp) return refuse(400, "invalid_remoteIp", "O IP de onde o cliente está fazendo a compra deve ser informado.");
      // seen: a refused card keeps no payment and answers invalid_action, not the documented invalid_creditCard
      if (b.creditCardToken === CARD_DECLINED) return refuse(400, "invalid_action", "Transação não autorizada. Verifique os dados do cartão de crédito e tente novamente.");
      if (b.creditCardToken !== CARD_OK) return refuse(400, "invalid_creditCard", "Cartão de crédito inválido.");
    }
    const pid = id("pay");
    const value = round2(Number(b.value));
    const p = {
      object: "payment", id: pid, dateCreated: FAKE_TODAY, customer: b.customer, value, netValue: round2(value - (card ? 0.49 + value * 0.0199 : 1.99)),
      billingType: b.billingType, status: card ? "CONFIRMED" : "PENDING", dueDate: b.dueDate, description: b.description ?? null,
      externalReference: b.externalReference ?? null, invoiceUrl: `https://fake.asaas.test/i/${pid}`,
      bankSlipUrl: b.billingType === "BOLETO" ? `https://fake.asaas.test/b/pdf/${pid}` : null,
      confirmedDate: card ? FAKE_TODAY : null, paymentDate: null, deleted: false, refunds: null as Obj[] | null,
    };
    payments.set(pid, p);
    return Response.json(p);
  }

  function refund(pid: string, b: Obj) {
    const p = payments.get(pid);
    if (!p) return notFound();
    const done = (p.refunds ?? []).filter((r: Obj) => r.status !== "CANCELLED").reduce((s: number, r: Obj) => s + r.value, 0);
    // seen: this text, and that its code is not invalid_action; which code it is was not seen
    if (!p.deleted && !(p.confirmedDate || p.paymentDate)) return refuse(400, "invalid_payment", "Somente é possível estornar cobranças recebidas ou confirmadas.");
    if (p.deleted || p.status === "REFUNDED")
      return refuse(400, "invalid_action", "Não é possível estornar esta cobrança.");
    if (refundTooSoon > 0 && p.billingType === "CREDIT_CARD") {
      refundTooSoon--;
      return refuse(400, "invalid_action", "Não é possível solicitar estorno para essa cobrança no momento. Tente novamente em alguns instantes."); // seen
    }
    const left = round2(p.value - done);
    const value = b.value === undefined || b.value === null ? left : round2(Number(b.value));
    if (!(value > 0) || value > left) return refuse(400, "invalid_value", "O valor do estorno não pode ser maior que o valor disponível para estorno.");
    // seen: a Pix entry keeps the description sent; a card entry has none, even when one was sent. Entries have no id.
    const entry = { id: null, dateCreated: `${FAKE_TODAY} 10:00:00`, status: "DONE", value, description: p.billingType === "PIX" ? (b.description ?? null) : null };
    p.refunds = [...(p.refunds ?? []), entry];
    if (round2(done + value) >= p.value) p.status = "REFUNDED";
    return Response.json(p);
  }

  // The Pix copia e cola and QR of a charge, as GET /v3/payments/{id}/pixQrCode answers: a card charge has none.
  function pixQrCode(pid: string) {
    const p = payments.get(pid);
    if (!p || p.deleted) return notFound();
    if (p.billingType === "CREDIT_CARD") return refuse(400, "invalid_billingType", "Esta cobrança não possui QR Code Pix.");
    return Response.json({ encodedImage: fakePixImage(pid), payload: fakePixPayload(pid), expirationDate: `${p.dueDate} 23:59:59`, description: p.description });
  }

  function route(req: Recorded): Response {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const [, what, pid, action] = /^\/v3\/(customers|payments)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(req.path) ?? [];
    if (what === "customers" && !pid && req.method === "POST") return createCustomer(b);
    if (what === "customers" && !pid && req.method === "GET") return page(filtered(customers.values(), req.query, ["externalReference", "cpfCnpj"]), req.query);
    if (what === "payments" && !pid && req.method === "POST") return createPayment(b);
    if (what === "payments" && !pid && req.method === "GET") return page(filtered(payments.values(), req.query, ["externalReference", "customer"]), req.query);
    if (what === "payments" && pid && !action && req.method === "GET") return payments.has(pid) ? Response.json(payments.get(pid)) : notFound();
    if (what === "payments" && pid && action === "refund" && req.method === "POST") return refund(pid, b);
    if (what === "payments" && pid && action === "pixQrCode" && req.method === "GET") return pixQrCode(pid);
    return notFound();
  }

  const http = startFakeHttp((req) => {
    // The payer pays a Pix or boleto charge (no key: this is not Asaas's API, it stands for the payer).
    const paid = /^\/__fake\/payments\/([^/]+)\/pay$/.exec(req.path);
    if (paid) {
      const p = payments.get(paid[1]!);
      if (!p) return notFound();
      Object.assign(p, { status: "RECEIVED", paymentDate: FAKE_TODAY, confirmedDate: FAKE_TODAY });
      return Response.json(p);
    }
    if (req.headers.get("access_token") !== FAKE_KEY)
      return refuse(401, "invalid_access_token", "A chave de API fornecida é inválida");
    const res = route(req);
    if (loseNext) {
      loseNext = false;
      return dropped();
    }
    return res;
  });

  return {
    ...http,
    customers,
    payments,
    // The next API request is carried out, then its answer is lost: the client sees a dropped connection.
    loseNextAnswer: () => void (loseNext = true),
    // The next `times` card refunds are refused, as Asaas does for some seconds after the charge is confirmed.
    refuseRefundsTooSoon: (times: number) => void (refundTooSoon = times),
    pay: (pid: string) => fetch(`${http.url}/__fake/payments/${pid}/pay`, { method: "POST" }),
    reset: () => {
      http.reset();
      customers.clear();
      payments.clear();
      loseNext = false;
      refundTooSoon = 0;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeAsaas();
  console.log(`fake Asaas on ${fake.url}/v3  (api key: ${FAKE_KEY})`);
}
