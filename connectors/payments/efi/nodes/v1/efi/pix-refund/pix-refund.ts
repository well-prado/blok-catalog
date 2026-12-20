// efi/pix-refund@1 (implements payment/refund@1): a devolução of a received Pix (PUT /v2/pix/:e2eId/devolucao/:id),
// all that is left or amountCents. Give the charge's txid (id) or the Pix's endToEndId. The devolução id is derived
// from ctx.stepKey, so it has one name on every start: the Pix is read first and a devolução already carrying that id
// is answered without sending; a PUT that finds the id taken (409) reads it back. A refund Efí does not carry out
// (NAO_REALIZADO) is provider_rejected.
import { type Ctx, efi, fail, idFromStep, randomId, raise, refunded, toCents, toValor } from "../lib/client.ts";

type Input = { id?: string; endToEndId?: string; amountCents?: number };
const REFUND_STATUS: Record<string, string> = { EM_PROCESSAMENTO: "processing", DEVOLVIDO: "refunded", NAO_REALIZADO: "failed" };

function answer(pix: any, dev: any, txid: string | null) {
  const paid = toCents(pix.valor);
  const others = (Array.isArray(pix.devolucoes) ? pix.devolucoes : []).filter((d: any) => d?.id !== dev.id);
  const total = refunded({ devolucoes: [...others, dev] });
  const s = String(dev.status ?? "");
  if (s === "NAO_REALIZADO") throw fail("provider_rejected", `Efí did not carry out the refund (NAO_REALIZADO)${typeof dev.motivo === "string" ? `: ${dev.motivo}` : ""}`);
  return {
    id: typeof pix.txid === "string" ? pix.txid : txid,
    endToEndId: String(pix.endToEndId),
    status: total >= paid ? "refunded" : total > 0 ? "partially_refunded" : "paid",
    provider: "efi" as const,
    amountCents: paid,
    refundedCents: total,
    refund: { id: String(dev.id), rtrId: typeof dev.rtrId === "string" ? dev.rtrId : null, amountCents: toCents(dev.valor), status: REFUND_STATUS[s] ?? "processing", providerStatus: s },
  };
}

export default async function execute(input: Input, ctx: Ctx) {
  if (!input.id && !input.endToEndId) throw fail("invalid_input", "give id (the charge's txid) or endToEndId");
  if (input.id !== undefined && !/^[a-zA-Z0-9]{26,35}$/.test(input.id)) throw fail("invalid_input", "id must be a txid: 26 to 35 letters and digits");
  if (input.endToEndId !== undefined && !/^[a-zA-Z0-9]{1,35}$/.test(input.endToEndId)) throw fail("invalid_input", "endToEndId must be letters and digits");
  if (input.amountCents !== undefined && (!Number.isInteger(input.amountCents) || input.amountCents < 1)) throw fail("invalid_input", "amountCents must be a positive integer (cents)");
  const api = efi(ctx);

  let e2e = input.endToEndId;
  if (!e2e) {
    const cob = await api.ok("GET", `/v2/cob/${input.id}`);
    const pixes = Array.isArray(cob?.pix) ? cob.pix : [];
    if (!pixes.length) throw fail("conflict", "the charge has not been paid: there is no Pix to refund");
    e2e = String(pixes[0].endToEndId);
  }
  const pix = await api.ok("GET", `/v2/pix/${encodeURIComponent(e2e)}`);
  const refundId = ctx.stepKey ? idFromStep(ctx.stepKey) : randomId();
  const mine = (Array.isArray(pix?.devolucoes) ? pix.devolucoes : []).find((d: any) => d?.id === refundId);
  if (mine) return answer(pix, mine, input.id ?? null);

  const left = toCents(pix.valor) - refunded(pix);
  const amount = input.amountCents ?? left;
  if (left <= 0) throw fail("conflict", "the Pix is already fully refunded");
  if (amount > left) throw fail("invalid_input", `amountCents ${amount} is above what is left to refund (${left})`);

  const path = `/v2/pix/${encodeURIComponent(e2e)}/devolucao/${refundId}`;
  const put = await api.call("PUT", path, { valor: toValor(amount) });
  let dev: any;
  if (put.status >= 200 && put.status < 300) dev = put.body;
  else if (put.status === 409) {
    dev = await api.ok("GET", path); // the id is taken: an earlier start's refund
    if (toCents(dev?.valor) !== amount) throw fail("conflict", "this devolução id already names a refund of another amount");
  } else raise(put);
  return answer(pix, dev, input.id ?? null);
}
