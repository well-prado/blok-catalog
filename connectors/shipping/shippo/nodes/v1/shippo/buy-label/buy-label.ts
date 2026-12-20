// shippo/buy-label@1: buys the label of a rate (POST /transactions, async false). IT CHARGES THE SHIPPO ACCOUNT.
// The rate is read first (GET /rates/{id}) for its price. Shippo documents no idempotency key for transactions, so:
// - a step that has started before (ctx.stepStarts > 1) buys nothing and answers maybe_bought with the rate id;
// - the transaction carries metadata = ctx.stepKey (or the input's reference), to find it in Shippo;
// - when the purchase gets no answer or a 5xx, it may have been made: the node answers maybe_bought, not an error.
import { type Ctx, fail, RATE_ID, raise, shippo, toCents } from "../lib/client.ts";

type Input = { rateId: string; labelFileType?: "PDF" | "PDF_4x6" | "PNG" | "ZPLII"; reference?: string };
type Output = {
  status: "bought" | "queued" | "maybe_bought";
  rateId: string;
  metadata?: string;
  transactionId?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  labelUrl?: string;
  priceCents?: number;
  currency?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = shippo(ctx);
  if (!RATE_ID.test(input.rateId ?? "")) throw fail("invalid_input", "rateId must be a Shippo rate object_id (32 hex characters)");
  const metadata = (input.reference ?? ctx.stepKey ?? undefined)?.slice(0, 100);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_bought", rateId: input.rateId, metadata };

  // The rate's price: a read; a failure here costs nothing.
  const rate = await api.call("GET", `/rates/${input.rateId}`);
  if (rate.kind !== "ok") raise(rate, "; nothing was bought");
  const out: Output = { status: "bought", rateId: input.rateId, metadata, currency: rate.body?.currency ? String(rate.body.currency) : undefined };
  const cents = toCents(rate.body?.amount);
  if (cents !== undefined) out.priceCents = cents;

  // The purchase.
  const tx = await api.call("POST", "/transactions", { rate: input.rateId, label_file_type: input.labelFileType ?? "PDF", async: false, metadata });
  if (tx.kind === "lost") return { ...out, status: "maybe_bought" };
  if (tx.kind !== "ok" || !tx.body?.object_id) raise(tx, "; nothing was bought");
  const t = tx.body;
  if (t.status === "ERROR") {
    const why = (t.messages ?? []).map((m: any) => [m?.source, m?.text].filter(Boolean).join(": ")).join("; ");
    throw fail("provider_rejected", why || "Shippo could not buy this label");
  }
  out.transactionId = String(t.object_id);
  if (t.status !== "SUCCESS") return { ...out, status: "queued" };
  if (t.tracking_number) out.trackingNumber = String(t.tracking_number);
  if (t.tracking_url_provider) out.trackingUrl = String(t.tracking_url_provider);
  if (t.label_url) out.labelUrl = String(t.label_url);
  return out;
}
