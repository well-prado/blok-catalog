// stripe/create-invoice@1: Bills a customer in a few calls. Each has its own idempotency key made from
// ctx.stepKey, so a step that starts again goes on with the same invoice.
import { post, fail, type Ctx } from "../lib/client.ts";

type Input = {
  customer: string;
  items: { price?: string; description?: string; amount?: number; currency?: string; quantity?: number }[];
  daysUntilDue?: number;
  description?: string;
  metadata?: Record<string, unknown>;
};
type Output = {
  invoiceId: string;
  number: string | null;
  status: string;
  amountDue: number;
  currency: string;
  url: string | null;
  pdf: string | null;
};

const invoiceOf = (x: any) => ({
  invoiceId: x.id, number: x.number ?? null, status: x.status, amountDue: x.amount_due, currency: x.currency, url: x.hosted_invoice_url ?? null, pdf: x.invoice_pdf ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const part = (name: string): Ctx => ({ ...ctx, stepKey: ctx.stepKey && `${ctx.stepKey}:${name}` });
  for (const [at, x] of input.items.entries()) {
    if (!x.price && (x.amount === undefined || !x.currency)) throw fail("invalid_input", `items[${at}] needs price, or amount and currency`);
  }
  const byEmail = input.daysUntilDue !== undefined;
  const draft = await post(part("invoice"), "/v1/invoices", {
    customer: input.customer, collection_method: byEmail ? "send_invoice" : "charge_automatically", days_until_due: input.daysUntilDue,
    description: input.description, currency: input.items.find((x) => x.currency)?.currency?.toLowerCase(), pending_invoice_items_behavior: "exclude", metadata: input.metadata,
  });
  for (const [at, x] of input.items.entries()) {
    const what = x.price ? { pricing: { price: x.price }, quantity: x.quantity ?? 1 } : { amount: x.amount, currency: x.currency!.toLowerCase() };
    await post(part(`item-${at}`), "/v1/invoiceitems", { customer: input.customer, invoice: draft.id, description: x.description, ...what });
  }
  const path = `/v1/invoices/${encodeURIComponent(draft.id)}`;
  const final = await post(part("finalize"), `${path}/finalize`, { auto_advance: true });
  return invoiceOf(byEmail ? await post(part("send"), `${path}/send`, {}) : final);
}
