// asaas/refund-charge@1: refunds a paid charge, all that is left or `value` reais (or `amountCents`); implements
// payment/refund@1. Asaas takes no idempotency key, so the refund leaves only on the step's first start, with its
// description ctx.stepKey when none is given. A later start never sends: it reads the charge and answers it when a
// refund with that description is there (Asaas keeps it on a Pix refund; a card refund carries none), else fails with
// timeout (it may have refunded).
import { asaas, type Ctx, fail, raise, toCharge } from "../lib/client";

type Input = { chargeId?: string; id?: string; value?: number; amountCents?: number; description?: string };

export default async function execute(input: Input, ctx: Ctx) {
  const api = asaas(ctx);
  const chargeId = input.chargeId ?? input.id;
  if (!chargeId) throw fail("invalid_input", "give chargeId (or id)");
  const path = `/payments/${encodeURIComponent(chargeId)}`;
  const marker = input.description ?? ctx.stepKey ?? undefined;
  const value = input.value ?? (input.amountCents === undefined ? undefined : input.amountCents / 100);

  if ((ctx.stepStarts ?? 1) > 1) {
    const r = await api.call("GET", path);
    if (r.kind !== "ok" || !r.body?.id) raise(r, false);
    const refunds: any[] = Array.isArray(r.body.refunds) ? r.body.refunds : [];
    if (marker && refunds.some((e) => e?.description === marker && e?.status !== "CANCELLED")) return toCharge(r.body);
    throw fail("timeout", "an earlier start of this step may have refunded and Asaas shows no refund it can tell apart; nothing was sent: read the charge with asaas/get-charge");
  }
  const r = await api.call("POST", `${path}/refund`, { value, description: marker }, 60_000);
  if (r.kind === "ok" && r.body?.id) return toCharge(r.body);
  raise(r, true);
}
