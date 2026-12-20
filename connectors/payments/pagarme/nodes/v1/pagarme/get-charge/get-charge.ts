// pagarme/get-charge@1 (implements payment/get@1): reads a charge (GET /charges/{id}) and answers it in the payment/*
// shape. Only reads: the way to settle a timeout or to confirm a webhook by hand.
import { type Ctx, fail, pagarme, toCharge } from "../lib/client.ts";

export default async function execute(input: { id: string }, ctx: Ctx) {
  if (!input.id || !/^[\w-]+$/.test(input.id)) throw fail("invalid_input", "id must be a Pagar.me charge id (ch_...)");
  const ch = await pagarme(ctx).call("GET", `/charges/${encodeURIComponent(input.id)}`);
  if (!ch?.id) throw fail("upstream_unavailable", "Pagar.me answered a charge without an id");
  return toCharge(ch);
}
