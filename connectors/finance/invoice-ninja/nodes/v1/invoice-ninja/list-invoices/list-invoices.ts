// invoice-ninja/list-invoices@1: Lists invoices, by client or status, a page at a time.
import { call, type Ctx, invoiceOf } from "../lib/client.ts";

type Input = { clientId?: string; clientStatus?: string; number?: string; limit?: number; page?: number };
type Output = {
  invoices: { id: string; number: string; clientId: string; status: "draft" | "sent" | "partial" | "paid" | "cancelled" | "reversed" | "other"; amount: number; balance: number; date: string; dueDate: string | null; url: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/invoices", {
    query: { client_id: input.clientId, client_status: input.clientStatus, number: input.number, per_page: input.limit ?? 20, page: input.page },
  });
  return { invoices: data.data.map(invoiceOf), total: data.meta?.pagination?.total ?? data.data.length };
}
