// xero/create-invoice@1: Creates a sales invoice (or a bill to pay), as a draft unless authorise is true.
import { call, type Ctx, once } from "../lib/client.ts";

type Input = {
  contactId: string;
  lines: { description: string; quantity: number; unitCents: number; accountCode?: string; itemCode?: string; taxType?: string }[];
  kind?: "ACCREC" | "ACCPAY";
  dueDate?: string;
  reference?: string;
  currency?: string;
  authorise?: boolean;
};
type Output = { id: string; number: string; invoiceStatus: string; totalCents: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api.xro/2.0/Invoices", {
    headers: once(ctx),
    json: {
      Invoices: [{
        Type: input.kind ?? "ACCREC", Contact: { ContactID: input.contactId }, Status: input.authorise ? "AUTHORISED" : "DRAFT",
        DueDate: input.dueDate, Reference: input.reference, CurrencyCode: input.currency,
        LineItems: input.lines.map((l) => ({
          Description: l.description, Quantity: l.quantity, UnitAmount: l.unitCents / 100, AccountCode: l.accountCode, ItemCode: l.itemCode, TaxType: l.taxType,
        })),
      }],
    },
  });
  const invoice = data.Invoices[0];
  return { id: invoice.InvoiceID, number: invoice.InvoiceNumber ?? "", invoiceStatus: invoice.Status, totalCents: Math.round(invoice.Total * 100) };
}
