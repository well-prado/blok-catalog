// mercadopago/create-payment@1: a Pix, boleto or tokenized-card payment (POST /v1/payments), keyed by ctx.stepKey.
// A declined card is an answer (status rejected), not an error: the caller decides what to tell the buyer.
import { fail, idempotencyKey, mercadopago, toAmount, toPayment, type Ctx } from "../lib/client";

type Input = {
  amountCents: number;
  method: "pix" | "boleto" | "card";
  currency?: string;
  customer: {
    email: string;
    firstName?: string;
    lastName?: string;
    document?: { type: "CPF" | "CNPJ"; number: string };
    address?: { zipCode?: string; streetName?: string; streetNumber?: string; neighborhood?: string; city?: string; federalUnit?: string };
  };
  cardToken?: string;
  installments?: number;
  paymentMethodId?: string;
  issuerId?: string;
  dueDate?: string;
  description?: string;
  externalReference?: string;
  notificationUrl?: string;
};

// YYYY-MM-DD is the end of that day in Brasília; a date-time with a zone goes as given.
function expiration(due: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(due) && !Number.isNaN(Date.parse(due))) return `${due}T23:59:59.000-03:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(due) && !Number.isNaN(Date.parse(due))) return due;
  throw fail("invalid_input", "dueDate must be YYYY-MM-DD or an ISO date-time with its zone");
}

function payer(c: Input["customer"]) {
  if (!c || typeof c.email !== "string" || !c.email.includes("@")) throw fail("invalid_input", "customer.email must be an email address");
  const a = c.address;
  return {
    email: c.email,
    ...(c.firstName && { first_name: c.firstName }),
    ...(c.lastName && { last_name: c.lastName }),
    ...(c.document && { identification: { type: c.document.type, number: c.document.number.replace(/\D/g, "") } }),
    ...(a && {
      address: {
        ...(a.zipCode && { zip_code: a.zipCode.replace(/\D/g, "") }),
        ...(a.streetName && { street_name: a.streetName }),
        ...(a.streetNumber && { street_number: a.streetNumber }),
        ...(a.neighborhood && { neighborhood: a.neighborhood }),
        ...(a.city && { city: a.city }),
        ...(a.federalUnit && { federal_unit: a.federalUnit }),
      },
    }),
  };
}

export function paymentBody(input: Input) {
  if (input.currency !== undefined && input.currency.toUpperCase() !== "BRL") throw fail("invalid_input", "Mercado Pago Brazil charges in BRL only");
  const body: Record<string, unknown> = {
    transaction_amount: toAmount(input.amountCents),
    description: input.description ?? "Payment",
    payer: payer(input.customer),
  };
  if (input.method === "pix") body.payment_method_id = "pix";
  else if (input.method === "boleto") body.payment_method_id = input.paymentMethodId ?? "bolbradesco";
  else if (input.method === "card") {
    if (!input.cardToken) throw fail("invalid_input", "a card payment needs cardToken");
    body.token = input.cardToken;
    body.installments = input.installments ?? 1;
    if (input.paymentMethodId) body.payment_method_id = input.paymentMethodId;
    if (input.issuerId) body.issuer_id = input.issuerId;
  } else throw fail("invalid_input", "method must be pix, boleto or card");
  if (input.dueDate) {
    if (input.method === "card") throw fail("invalid_input", "dueDate is for pix and boleto");
    body.date_of_expiration = expiration(input.dueDate);
  }
  if (input.externalReference) body.external_reference = input.externalReference;
  if (input.notificationUrl) body.notification_url = input.notificationUrl;
  return body;
}

export default async function execute(input: Input, ctx: Ctx) {
  const body = paymentBody(input);
  const mp = mercadopago(ctx);
  const p = await mp.call("POST", "/v1/payments", body, idempotencyKey(ctx));
  if (p?.id == null || typeof p.status !== "string") throw fail("timeout", "Mercado Pago answered without a payment id; it may have acted: a retry with the same step key answers what it made");
  return toPayment(p);
}
