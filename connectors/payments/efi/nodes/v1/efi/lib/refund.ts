// What efi/pix-refund@1 and @2 share: the refund itself.
import { type Ctx, efi, fail, idFromStep, randomId, raise, refunded, toCents, toValor } from "./client.ts";

export type RefundInput = { id?: string; endToEndId?: string; amountCents?: number };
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

// All that is left when no amount is given: the nodes decide whether that may be left unsaid.
export async function refund(input: RefundInput, ctx: Ctx) {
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

// What a refund node takes from @2 on: a part, or the whole rest said out loud. A template that reads nothing leaves
// its key out, and that must never turn into a refund of everything.
export function partOrFull(input: { amountCents?: number; full?: boolean }): number | undefined {
  const { amountCents, full } = input;
  if (full === true && amountCents === undefined) return undefined;
  if (full === undefined && Number.isSafeInteger(amountCents) && amountCents! >= 1) return amountCents;
  throw fail("invalid_input", "give amountCents, a positive whole number, or full: true for all that is left: one of them");
}
