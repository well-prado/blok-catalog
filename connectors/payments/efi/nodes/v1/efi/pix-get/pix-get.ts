// efi/pix-get@1 (implements payment/get@1): reads an immediate Pix charge by its txid (GET /v2/cob/:txid) and answers it
// in the payment/* shape, the Pix received and refunded included. Only reads.
import { type Ctx, efi, fail, toCharge } from "../lib/client.ts";

export default async function execute(input: { id: string }, ctx: Ctx) {
  if (!/^[a-zA-Z0-9]{26,35}$/.test(input.id ?? "")) throw fail("invalid_input", "id must be a txid: 26 to 35 letters and digits");
  return toCharge(await efi(ctx).ok("GET", `/v2/cob/${input.id}`));
}
