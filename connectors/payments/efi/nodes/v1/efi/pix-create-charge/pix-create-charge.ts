// efi/pix-create-charge@1 (implements payment/charge@1, method pix only): an immediate Pix charge (cob), amount in
// cents, then its QR code. The txid is derived from ctx.stepKey (yours when given), so the charge has one name on every
// start: a step that has started before reads it first and answers it, and a PUT that finds the txid taken (409) reads
// it back. The cob found must be for the same amount and Pix key, else conflict: a txid never names two charges.
import { type Ctx, efi, fail, idFromStep, randomId, raise, toCents, toCharge, toValor } from "../lib/client.ts";

type Input = {
  amountCents: number;
  currency: "BRL";
  method: "pix";
  customer?: { name: string; document: string };
  description?: string;
  expiresInSeconds?: number;
  txid?: string;
};

function check(input: Input) {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) throw fail("invalid_input", "amountCents must be a positive integer (cents)");
  if (input.currency !== "BRL") throw fail("invalid_input", "Efí charges Pix in BRL only");
  if (input.method !== "pix") throw fail("invalid_input", "Efí's Pix API charges by pix only");
  if (input.txid !== undefined && !/^[a-zA-Z0-9]{26,35}$/.test(input.txid)) throw fail("invalid_input", "txid must be 26 to 35 letters and digits");
  if (input.description !== undefined && input.description.length > 140) throw fail("invalid_input", "description holds 140 characters at most");
  const exp = input.expiresInSeconds ?? 3600;
  if (!Number.isInteger(exp) || exp < 1) throw fail("invalid_input", "expiresInSeconds must be a positive integer");
  if (!input.customer) return undefined;
  const doc = String(input.customer.document ?? "").replace(/\D/g, "");
  if (!input.customer.name || (doc.length !== 11 && doc.length !== 14)) throw fail("invalid_input", "customer needs a name and a CPF (11 digits) or CNPJ (14 digits) document");
  return doc.length === 11 ? { cpf: doc, nome: input.customer.name } : { cnpj: doc, nome: input.customer.name };
}

export default async function execute(input: Input, ctx: Ctx) {
  const devedor = check(input);
  const api = efi(ctx);
  if (!api.pixKey) throw fail("unauthorized", "the efi connection has no pixKey field: the account's Pix key that receives the charge");
  const txid = input.txid ?? (ctx.stepKey ? idFromStep(ctx.stepKey) : randomId());
  const path = `/v2/cob/${txid}`;
  const body = {
    calendario: { expiracao: input.expiresInSeconds ?? 3600 },
    ...(devedor ? { devedor } : {}),
    valor: { original: toValor(input.amountCents) },
    chave: api.pixKey,
    ...(input.description ? { solicitacaoPagador: input.description } : {}),
  };

  let cob: any = null;
  if ((ctx.stepStarts ?? 1) > 1) {
    const seen = await api.call("GET", path);
    if (seen.status === 200) cob = seen.body;
    else if (seen.status !== 404) raise(seen);
  }
  if (!cob) {
    const put = await api.call("PUT", path, body);
    if (put.status >= 200 && put.status < 300) cob = put.body;
    else if (put.status === 409) cob = await api.ok("GET", path); // the txid is taken: by an earlier start, or not ours
    else raise(put);
  }
  if (cob?.txid !== txid || toCents(cob?.valor?.original) !== input.amountCents || cob?.chave !== api.pixKey)
    throw fail("conflict", "this txid already names another charge (a different amount or Pix key)");
  const qr = cob.loc?.id !== undefined && cob.loc?.id !== null ? await api.ok("GET", `/v2/loc/${encodeURIComponent(cob.loc.id)}/qrcode`) : null;
  return toCharge(cob, qr);
}
