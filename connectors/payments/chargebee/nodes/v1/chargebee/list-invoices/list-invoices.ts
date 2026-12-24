// chargebee/list-invoices@1: Lists invoices, by customer, subscription or status, the newest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  customerId?: string;
  subscriptionId?: string;
  status?: "paid" | "posted" | "payment_due" | "not_paid" | "voided" | "pending";
  limit?: number;
  cursor?: string;
};
type Output = {
  invoices: { id: string; customerId: string; subscriptionId: string | null; status: string; currency: string; totalCents: number; dueCents: number; date: number | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/invoices", {
    query: {
      "customer_id[is]": input.customerId, "subscription_id[is]": input.subscriptionId, "status[is]": input.status, "sort_by[desc]": "date", limit: input.limit ?? 20, offset: input.cursor,
    },
  });
  return {
    invoices: data.list.map(({ invoice: x }: any) => ({
      id: x.id, customerId: x.customer_id, subscriptionId: x.subscription_id ?? null, status: x.status, currency: x.currency_code, totalCents: x.total ?? 0, dueCents: x.amount_due ?? 0,
      date: x.date ?? null,
    })),
    cursor: data.next_offset ?? null,
  };
}
