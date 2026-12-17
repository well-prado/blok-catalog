// stripe/create-payment-intent@1: creates a PaymentIntent, amount in minor units. ctx.stepKey is the Idempotency-Key
// (lib/client.ts): a retried or replayed step gets the same PaymentIntent back, never a second one.
import { type Ctx, post } from "../lib/client";

type Input = {
  amount: number;
  currency: string;
  customer?: string;
  description?: string;
  metadata?: Record<string, string>;
  automaticPaymentMethods?: boolean;
};

export default async function execute(input: Input, ctx: Ctx) {
  const pi = await post(ctx, "/v1/payment_intents", {
    amount: input.amount,
    currency: input.currency.toLowerCase(),
    customer: input.customer,
    description: input.description,
    metadata: input.metadata,
    automatic_payment_methods: input.automaticPaymentMethods === false ? undefined : { enabled: true },
  });
  return {
    paymentIntentId: String(pi.id),
    status: String(pi.status),
    amount: pi.amount,
    currency: String(pi.currency),
    clientSecret: String(pi.client_secret),
    customer: pi.customer ?? null,
  };
}
