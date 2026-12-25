// efi/pix-refund@2: refunds amountCents, or all that is left when the step says full: true. An input with neither, as a
// misspelled template leaves it, is refused before anything is sent (efi/pix-refund@1 refunds everything then).
import type { Ctx } from "../../../v1/efi/lib/client.ts";
import { partOrFull, refund } from "../../../v1/efi/lib/refund.ts";

type Input = { id?: string; endToEndId?: string; amountCents?: number; full?: true };

export default async function execute(input: Input, ctx: Ctx) {
  const { full, ...rest } = input;
  return refund({ ...rest, amountCents: partOrFull(input) }, ctx);
}
