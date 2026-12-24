// quickbooks/create-invoice@1: Creates an invoice for a customer.
import { call, type Ctx, company, requestId } from "../lib/client.ts";

type Input = {
  customerId: string;
  lines: { itemId: string; amountCents: number; quantity?: number; description?: string }[];
  dueDate?: string;
  email?: string;
  memo?: string;
};
type Output = { id: string; number: string | null; totalCents: number; balanceCents: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `${company(ctx)}/invoice`, {
    query: { requestid: requestId(ctx) },
    json: {
      CustomerRef: { value: input.customerId }, DueDate: input.dueDate,
      BillEmail: input.email && { Address: input.email }, CustomerMemo: input.memo && { value: input.memo },
      Line: input.lines.map((l) => ({
        DetailType: "SalesItemLineDetail", Amount: l.amountCents / 100, Description: l.description,
        SalesItemLineDetail: { ItemRef: { value: l.itemId }, Qty: l.quantity, UnitPrice: l.quantity ? l.amountCents / 100 / l.quantity : undefined },
      })),
    },
  });
  const cents = (amount: number) => Math.round(amount * 100);
  return { id: data.Invoice.Id, number: data.Invoice.DocNumber ?? null, totalCents: cents(data.Invoice.TotalAmt), balanceCents: cents(data.Invoice.Balance) };
}
