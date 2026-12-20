// pagarme/create-order@1 (implements payment/charge@1): an order with one charge by Pix, boleto or card token, amount
// in cents. ctx.stepKey is the Idempotency-Key, and the order's `code` (yours, else derived from ctx.stepKey) is how a
// step that has started before finds what it made: it lists orders by that code first and answers the one it finds,
// never sending a second order. A refused card (Pagar.me answers 200 with the charge failed) is provider_rejected.
import { createHash } from "node:crypto";
import { type Ctx, fail, failureText, pagarme, toCharge } from "../lib/client.ts";

type Address = { line1: string; line2?: string; zipCode: string; city: string; state: string; country?: string };
type Input = {
  amountCents: number;
  currency: "BRL";
  method: "pix" | "boleto" | "card";
  customer: { name: string; document: string; email?: string; phone?: string; address?: Address };
  cardToken?: string;
  dueDate?: string;
  description?: string;
  code?: string;
  expiresInSeconds?: number;
  installments?: number;
  statementDescriptor?: string;
};

const PAYMENT_METHOD = { pix: "pix", boleto: "boleto", card: "credit_card" } as const;

// Pagar.me's order code holds 52 characters at most: a longer step key is hashed, the same on every start.
export const orderCode = (stepKey: string) => (stepKey.length <= 52 ? stepKey : `blk_${createHash("sha256").update(stepKey).digest("hex").slice(0, 48)}`);

// "+55 11 99999-8888" or "11999998888" -> Pagar.me's phone object (Brazilian numbers only).
function phone(raw: string) {
  let d = raw.replace(/\D/g, "");
  if (!raw.trim().startsWith("+") && (d.length === 10 || d.length === 11)) d = `55${d}`;
  if (!d.startsWith("55") || (d.length !== 12 && d.length !== 13)) throw fail("invalid_input", "customer.phone must be a Brazilian number: +55, the area code and the number");
  return { country_code: "55", area_code: d.slice(2, 4), number: d.slice(4) };
}

function check(input: Input) {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) throw fail("invalid_input", "amountCents must be a positive integer (cents)");
  if (input.currency !== "BRL") throw fail("invalid_input", "Pagar.me charges in BRL only");
  const doc = String(input.customer?.document ?? "").replace(/\D/g, "");
  if (!input.customer?.name || (doc.length !== 11 && doc.length !== 14)) throw fail("invalid_input", "customer needs a name and a CPF (11 digits) or CNPJ (14 digits) document");
  if (!input.customer.email) throw fail("invalid_input", "Pagar.me needs customer.email");
  if (input.method === "pix" && !input.customer.phone) throw fail("invalid_input", "a Pix charge needs customer.phone (Pagar.me asks for name, email, document and phones)");
  if (input.method === "boleto" && !input.customer.address) throw fail("invalid_input", "a boleto needs customer.address (Pagar.me asks for name, address and document)");
  if (input.method === "card" && !input.cardToken) throw fail("invalid_input", "a card charge needs cardToken (from Pagar.me's tokenization)");
  if (input.method !== "card" && input.cardToken) throw fail("invalid_input", "cardToken is only for method card");
  if (input.dueDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw fail("invalid_input", "dueDate must be YYYY-MM-DD");
  return doc;
}

function body(input: Input, doc: string, code: string | undefined) {
  const c = input.customer;
  const address = c.address && { line_1: c.address.line1, line_2: c.address.line2, zip_code: c.address.zipCode.replace(/\D/g, ""), city: c.address.city, state: c.address.state, country: c.address.country ?? "BR" };
  const method = PAYMENT_METHOD[input.method];
  const payment: Record<string, unknown> = { payment_method: method, amount: input.amountCents };
  if (input.method === "pix") payment.pix = { expires_in: input.expiresInSeconds ?? 3600 };
  if (input.method === "boleto") payment.boleto = { due_at: input.dueDate ? `${input.dueDate}T23:59:59Z` : undefined, instructions: input.description };
  if (input.method === "card")
    payment.credit_card = {
      operation_type: "auth_and_capture",
      installments: input.installments ?? 1,
      statement_descriptor: input.statementDescriptor,
      card_token: input.cardToken,
      card: address ? { billing_address: address } : undefined,
    };
  return {
    code,
    closed: true,
    items: [{ amount: input.amountCents, description: input.description ?? "Pedido", quantity: 1, code: "item" }],
    customer: {
      name: c.name,
      email: c.email,
      document: doc,
      document_type: doc.length === 11 ? "CPF" : "CNPJ",
      type: doc.length === 11 ? "individual" : "company",
      phones: c.phone ? { mobile_phone: phone(c.phone) } : undefined,
      address,
    },
    payments: [payment],
  };
}

function answer(order: any) {
  const ch = Array.isArray(order?.charges) ? order.charges[0] : null;
  if (!ch?.id) throw fail("upstream_unavailable", "Pagar.me answered an order without a charge");
  if (ch.status === "failed") throw fail("provider_rejected", `Pagar.me refused the charge: ${failureText(ch)}`);
  return toCharge(ch, order.id);
}

export default async function execute(input: Input, ctx: Ctx) {
  const doc = check(input);
  const api = pagarme(ctx);
  const code = input.code ?? (ctx.stepKey ? orderCode(ctx.stepKey) : undefined);

  if ((ctx.stepStarts ?? 1) > 1 && code) {
    const list = await api.call("GET", `/orders?${new URLSearchParams({ code, page: "1", size: "30" })}`);
    const mine = (Array.isArray(list?.data) ? list.data : []).filter((o: any) => o?.code === code);
    mine.sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));
    if (mine[0]) return answer(mine[0]);
  }
  const timeout = input.method === "card" ? api.CARD_TIMEOUT_MS : undefined;
  return answer(await api.call("POST", "/orders", body(input, doc, code), ctx.stepKey, timeout));
}
