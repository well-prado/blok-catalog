// focusnfe/issue-nfse@1: an NFS-e at Focus NFe (POST /v2/nfse?ref=). Focus queues it: the answer is status processing
// and the workflow polls focusnfe/get@1. The ref (the input's, else derived from ctx.stepKey) is Focus's idempotency
// key, and a step that has started before reads the note by it first, so one step never issues two notes.
import { type Ctx, decimal, fail, issue, refFor } from "../lib/client.ts";

type Address = { street: string; number: string; complement?: string; district: string; cityCode: string; city?: string; state: string; postalCode: string };
type Input = {
  ref?: string;
  amountCents: number;
  service: { description: string; serviceCode: string; municipalTaxCode?: string; issRate?: number; issWithheld?: boolean };
  customer: { name: string; document: string; email?: string; address?: Address };
  municipalCode?: string;
  issuer?: { cnpj: string; municipalRegistration?: string; municipalCode?: string };
  issuedAt?: string;
  simplesNacional?: boolean;
  natureOfOperation?: string;
};

export default async function execute(input: Input, ctx: Ctx) {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) throw fail("invalid_input", "amountCents must be a whole number of centavos, 1 or more");
  const conn = ctx.connections?.focusnfe ?? {};
  const cnpj = input.issuer?.cnpj ?? conn.cnpj;
  const city = input.issuer?.municipalCode ?? input.municipalCode ?? conn.codigoMunicipio;
  if (!cnpj || !city) throw fail("invalid_input", "no issuer: give issuer.cnpj and municipalCode, or set cnpj and codigoMunicipio on the focusnfe connection");
  const ref = refFor(input.ref, ctx.stepKey);
  const doc = input.customer.document.replace(/\D/g, "");
  const a = input.customer.address;
  const body = {
    data_emissao: input.issuedAt ?? new Date().toISOString(),
    natureza_operacao: input.natureOfOperation ?? "1",
    optante_simples_nacional: input.simplesNacional ?? false,
    prestador: { cnpj, inscricao_municipal: input.issuer?.municipalRegistration ?? (input.issuer ? undefined : conn.inscricaoMunicipal), codigo_municipio: city },
    tomador: {
      ...(doc.length === 14 ? { cnpj: doc } : { cpf: doc }),
      razao_social: input.customer.name,
      email: input.customer.email,
      endereco: a && { logradouro: a.street, numero: a.number, complemento: a.complement, bairro: a.district, codigo_municipio: a.cityCode, uf: a.state, cep: a.postalCode },
    },
    servico: {
      valor_servicos: decimal(input.amountCents),
      discriminacao: input.service.description,
      item_lista_servico: input.service.serviceCode,
      codigo_tributario_municipio: input.service.municipalTaxCode,
      aliquota: input.service.issRate,
      iss_retido: input.service.issWithheld ?? false,
    },
  };
  return issue(ctx, "nfse", ref, body);
}
