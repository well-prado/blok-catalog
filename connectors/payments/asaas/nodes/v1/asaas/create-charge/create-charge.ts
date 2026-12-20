// asaas/create-charge@1: a Pix, boleto or card-token charge, value in reais. Asaas takes no idempotency key, so the
// charge carries externalReference (ctx.stepKey when none is given), and a step that has started before (a crash or a
// timeout after it began) looks it up by that before anything else: a charge found is answered, never made again. When
// a full list shows none, a Pix or boleto charge is created (a duplicate is a QR or slip nobody pays, never money
// taken); a card charge is never sent again, since an earlier one may still be in flight (Asaas allows 60 s), and the
// node fails with timeout.
import { asaas, type Ctx, fail, raise, toCharge } from "../lib/client";

type Input = {
  customer: string;
  billingType: "PIX" | "BOLETO" | "CREDIT_CARD";
  value: number;
  dueDate: string;
  description?: string;
  externalReference?: string;
  creditCardToken?: string;
  remoteIp?: string;
};

const CARD_TIMEOUT_MS = 60_000; // Asaas's docs ask for at least 60 s on a request that processes a card

export default async function execute(input: Input, ctx: Ctx) {
  const api = asaas(ctx);
  const ref = input.externalReference ?? ctx.stepKey ?? undefined;
  const card = input.billingType === "CREDIT_CARD";
  if (card && (!input.creditCardToken || !input.remoteIp))
    throw fail("invalid_input", "a CREDIT_CARD charge needs creditCardToken and remoteIp");
  const look = async () => (ref ? api.byReference("/payments", ref) : null);

  if ((ctx.stepStarts ?? 1) > 1) {
    const found = await look();
    if (found) return toCharge(found);
    if (card || !ref)
      throw fail("timeout", "an earlier start of this step may have charged and Asaas does not list it yet; nothing was sent: read it with asaas/get-charge by externalReference");
  }

  const body = {
    customer: input.customer,
    billingType: input.billingType,
    value: input.value,
    dueDate: input.dueDate,
    description: input.description,
    externalReference: ref,
    creditCardToken: input.creditCardToken,
    remoteIp: input.remoteIp, // the buyer's address, not the server's
  };
  const timeout = card ? CARD_TIMEOUT_MS : undefined;
  let r = await api.call("POST", "/payments", body, timeout);
  for (let i = 1; i <= 2 && r.kind === "not_sent"; i++) {
    await new Promise((ok) => setTimeout(ok, 500 * i)); // it never left, so sending it again cannot charge twice
    r = await api.call("POST", "/payments", body, timeout);
  }
  if (r.kind === "ok" && r.body?.id) return toCharge(r.body);
  // Asaas keeps no charge for a card it refused (documented); look once anyway before calling it refused.
  if (r.kind === "refused" && r.status === 400 && card) {
    const seen = await look().catch(() => null);
    if (seen) return toCharge(seen);
  }
  raise(r, true);
}
