// paypal/refund@2: refunds amountCents, or all that is left when the step says full: true. An input with neither, as a
// misspelled template leaves it, is refused before anything is sent (paypal/refund@1 refunds everything then).
// Without currency, a part is refunded in the capture's own, read from PayPal first.
import type { Ctx } from "../../../v1/paypal/lib/client.ts";
import { captureCurrency, partOrFull, refund } from "../../../v1/paypal/lib/refund.ts";

type Input = { id: string; amountCents?: number; full?: true; currency?: string; noteToPayer?: string; invoiceId?: string };

export default async function execute(input: Input, ctx: Ctx) {
  const { full, ...rest } = input;
  const amountCents = partOrFull(input);
  const currency = input.currency ?? (amountCents === undefined ? undefined : await captureCurrency(input.id, ctx));
  return refund({ ...rest, amountCents, currency }, ctx);
}
