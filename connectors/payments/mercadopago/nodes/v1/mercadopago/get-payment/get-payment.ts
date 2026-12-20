// mercadopago/get-payment@1: reads a payment (GET /v1/payments/{id}). Changes nothing.
import { fail, mercadopago, toPayment, type Ctx } from "../lib/client";

export default async function execute(input: { id: string }, ctx: Ctx) {
  const id = String(input?.id ?? "");
  if (!/^[0-9]+$/.test(id)) throw fail("invalid_input", "id must be a Mercado Pago payment id (digits)");
  const p = await mercadopago(ctx).call("GET", `/v1/payments/${id}`);
  if (p?.id == null) throw fail("upstream_unavailable", "Mercado Pago answered without a payment id");
  return toPayment(p);
}
