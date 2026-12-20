// asaas/get-pix-qrcode@1: the Pix "copia e cola" and QR code of a charge (GET /v3/payments/{id}/pixQrCode): Asaas's
// payload (the EMV text the payer pastes in their bank's app), the QR as a PNG in base64 and when it expires. Works for
// a PIX charge, and for a BOLETO one on an account with Pix on boletos. Only reads.
import { asaas, type Ctx, fail, raise } from "../lib/client";

export default async function execute(input: { chargeId?: string; id?: string }, ctx: Ctx) {
  const chargeId = input.chargeId ?? input.id;
  if (!chargeId) throw fail("invalid_input", "give chargeId (or id)");
  const r = await asaas(ctx).call("GET", `/payments/${encodeURIComponent(chargeId)}/pixQrCode`);
  if (r.kind === "ok" && typeof r.body?.payload === "string" && r.body.payload) {
    return {
      chargeId,
      payload: r.body.payload as string,
      encodedImage: typeof r.body.encodedImage === "string" ? r.body.encodedImage : null,
      expirationDate: typeof r.body.expirationDate === "string" ? r.body.expirationDate : null,
    };
  }
  raise(r, false);
}
