// efi/pix-refund@1 (implements payment/refund@1): a devolução of a received Pix (PUT /v2/pix/:e2eId/devolucao/:id),
// all that is left or amountCents. Give the charge's txid (id) or the Pix's endToEndId. The devolução id is derived
// from ctx.stepKey, so it has one name on every start: the Pix is read first and a devolução already carrying that id
// is answered without sending; a PUT that finds the id taken (409) reads it back. A refund Efí does not carry out
// (NAO_REALIZADO) is provider_rejected.
import type { Ctx } from "../lib/client.ts";
import { refund, type RefundInput } from "../lib/refund.ts";

export default async function execute(input: RefundInput, ctx: Ctx) {
  return refund(input, ctx);
}
