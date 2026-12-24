// stripe/list-invoices@1: Lists invoices, the newest first, of a customer or with a status.
import { get, type Ctx } from "../lib/client.ts";

type Input = {
  customer?: string;
  subscription?: string;
  status?: "draft" | "open" | "paid" | "uncollectible" | "void";
  limit?: number;
  cursor?: string;
};
type Output = {
  invoices: { invoiceId: string; number: string | null; status: string; amountDue: number; currency: string; url: string | null; pdf: string | null }[];
  nextCursor: string | null;
};

const invoiceOf = (x: any) => ({
  invoiceId: x.id, number: x.number ?? null, status: x.status, amountDue: x.amount_due, currency: x.currency, url: x.hosted_invoice_url ?? null, pdf: x.invoice_pdf ?? null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const res = await get(ctx, "/v1/invoices", { customer: input.customer, subscription: input.subscription, status: input.status, limit: input.limit ?? 20, starting_after: input.cursor });
  return { invoices: res.data.map(invoiceOf), nextCursor: res.has_more ? res.data.at(-1).id : null };
}
