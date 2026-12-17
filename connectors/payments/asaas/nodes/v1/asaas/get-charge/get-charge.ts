// asaas/get-charge@1: reads a charge by id, or the oldest charge carrying exactly an externalReference (every page
// read: Asaas's filter is not trusted). Only reads.
import { asaas, type Ctx, fail, raise, toCharge } from "../lib/client";

export default async function execute(input: { chargeId?: string; externalReference?: string }, ctx: Ctx) {
  const api = asaas(ctx);
  if (input.chargeId) {
    const r = await api.call("GET", `/payments/${encodeURIComponent(input.chargeId)}`);
    if (r.kind === "ok" && r.body?.id) return toCharge(r.body);
    raise(r, false);
  }
  if (!input.externalReference) throw new Error("give chargeId or externalReference");
  const found = await api.byReference("/payments", input.externalReference);
  if (!found) throw fail("asaas_not_found", "no Asaas charge carries this externalReference");
  return toCharge(found);
}
