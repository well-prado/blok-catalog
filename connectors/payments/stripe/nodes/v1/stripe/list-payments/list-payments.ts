// stripe/list-payments@1: Lists payments, the newest first, of a customer or in a stretch of time.
import { get, type Ctx } from "../lib/client.ts";

type Input = { customer?: string; createdFrom?: number; createdUntil?: number; limit?: number; cursor?: string };
type Output = {
  payments: { paymentIntentId: string; status: string; amount: number; amountReceived: number; currency: string; customer: string | null; description: string | null; metadata: unknown; created: number }[];
  nextCursor: string | null;
};

const paymentOf = (p: any) => ({
  paymentIntentId: p.id, status: p.status, amount: p.amount, amountReceived: p.amount_received ?? 0, currency: p.currency, customer: p.customer ?? null,
  description: p.description ?? null, metadata: p.metadata ?? {}, created: p.created,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const res = await get(ctx, "/v1/payment_intents", {
    customer: input.customer, created: { gte: input.createdFrom, lt: input.createdUntil }, limit: input.limit ?? 20, starting_after: input.cursor,
  });
  return { payments: res.data.map(paymentOf), nextCursor: res.has_more ? res.data.at(-1).id : null };
}
