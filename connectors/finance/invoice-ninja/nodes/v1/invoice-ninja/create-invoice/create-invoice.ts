// invoice-ninja/create-invoice@1: Writes an invoice; with send it is e-mailed to the client too.
// Invoice Ninja takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, invoiceOf } from "../lib/client.ts";

type Input = {
  clientId: string;
  items: { description: string; price: number; quantity?: number; product?: string }[];
  date?: string;
  dueDate?: string;
  number?: string;
  publicNotes?: string;
  send?: boolean;
};
type Output = {
  status: "created" | "maybe_created";
  invoice?: { id: string; number: string; clientId: string; status: "draft" | "sent" | "partial" | "paid" | "cancelled" | "reversed" | "other"; amount: number; balance: number; date: string; dueDate: string | null; url: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/invoices", {
    query: { send_email: input.send ? true : undefined },
    json: {
      client_id: input.clientId, date: input.date, due_date: input.dueDate, number: input.number, public_notes: input.publicNotes,
      line_items: input.items.map((x) => ({ product_key: x.product ?? "", notes: x.description, cost: x.price, quantity: x.quantity ?? 1 })),
    },
    write: true,
  });
  return { status: "created", invoice: invoiceOf(data.data) };
}
