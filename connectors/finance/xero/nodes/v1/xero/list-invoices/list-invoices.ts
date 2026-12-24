// xero/list-invoices@1: Lists invoices, 100 a page.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  statuses?: ("DRAFT" | "SUBMITTED" | "AUTHORISED" | "PAID" | "VOIDED")[];
  contactId?: string;
  page?: number;
};
type Output = {
  invoices: { id: string; number: string; invoiceStatus: string; contactName: string; currency: string; totalCents: number; dueCents: number; dueDate: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api.xro/2.0/Invoices", {
    query: { Statuses: input.statuses?.join(","), ContactIDs: input.contactId, page: input.page ?? 1 },
  });
  const invoices = data.Invoices.map((x: any) => ({
    id: x.InvoiceID, number: x.InvoiceNumber ?? "", invoiceStatus: x.Status, contactName: x.Contact?.Name ?? "", currency: x.CurrencyCode,
    totalCents: Math.round(x.Total * 100), dueCents: Math.round(x.AmountDue * 100), dueDate: x.DueDateString?.slice(0, 10) ?? null,
  }));
  return { invoices };
}
