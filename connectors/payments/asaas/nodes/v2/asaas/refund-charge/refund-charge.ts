// asaas/refund-charge@2: refunds amountCents, or all that is left when the step says full: true. An input with neither, as a
// misspelled template leaves it, is refused before anything is sent (asaas/refund-charge@1 refunds everything then).
import type { Ctx } from "../../../v1/asaas/lib/client";
import { partOrFull, refund } from "../../../v1/asaas/lib/refund";

type Input = { id: string; amountCents?: number; full?: true; description?: string };

export default async function execute(input: Input, ctx: Ctx) {
  const { full, ...rest } = input;
  return refund({ ...rest, amountCents: partOrFull(input) }, ctx);
}
