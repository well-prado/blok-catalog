// stripe/get-payment@1: Reads a payment (a PaymentIntent) and where it stands.
import { get, type Ctx } from "../lib/client.ts";

type Input = { paymentIntentId: string };
type Output = {
  paymentIntentId: string;
  status: string;
  amount: number;
  amountReceived: number;
  currency: string;
  customer: string | null;
  description: string | null;
  metadata: unknown;
  created: number;
};

const paymentOf = (p: any) => ({
  paymentIntentId: p.id, status: p.status, amount: p.amount, amountReceived: p.amount_received ?? 0, currency: p.currency, customer: p.customer ?? null,
  description: p.description ?? null, metadata: p.metadata ?? {}, created: p.created,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return paymentOf(await get(ctx, `/v1/payment_intents/${encodeURIComponent(input.paymentIntentId)}`));
}
