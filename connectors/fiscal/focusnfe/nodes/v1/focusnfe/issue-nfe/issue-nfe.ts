// focusnfe/issue-nfe@1: an NF-e (products) at Focus NFe (POST /v2/nfe?ref=). amountCents must be the items' sum,
// checked before sending; every value is computed in centavos and sent as an exact decimal. Focus queues it: the
// answer is status processing and the workflow polls focusnfe/get@1 with kind nfe. The ref (the input's, else derived
// from ctx.stepKey) is Focus's idempotency key; a step that has started before reads the note by it first.
import { type Ctx, decimal, fail, issue, refFor } from "../lib/client.ts";

type Item = {
  code: string; description: string; ncm: string; cfop: string; unit?: string; quantity: number; unitPriceCents: number;
  icmsSituation?: string; icmsOrigin?: string; pisSituation?: string; cofinsSituation?: string;
};
type Address = { street: string; number: string; complement?: string; district: string; cityCode: string; city?: string; state: string; postalCode: string };
type Input = {
  ref?: string;
  amountCents: number;
  items: Item[];
  customer: { name: string; document: string; email?: string; address?: Address };
  municipalCode?: string;
  issuer?: { cnpj: string; municipalRegistration?: string; municipalCode?: string };
  natureOfOperation?: string;
  issuedAt?: string;
  finalConsumer?: boolean;
};

const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 1;

export default async function execute(input: Input, ctx: Ctx) {
  const cnpj = input.issuer?.cnpj ?? ctx.connections?.focusnfe?.cnpj;
  if (!cnpj) throw fail("invalid_input", "no issuer: give issuer.cnpj or set cnpj on the focusnfe connection");
  const a = input.customer.address;
  if (!a?.city) throw fail("invalid_input", "an NF-e needs the destinatário's address with its city name");
  if (!input.items?.length || !input.items.every((i) => whole(i.quantity) && whole(i.unitPriceCents)))
    throw fail("invalid_input", "every item needs a whole quantity and unitPriceCents of 1 or more");
  const gross = input.items.map((i) => i.quantity * i.unitPriceCents);
  const total = gross.reduce((n, g) => n + g, 0);
  if (total !== input.amountCents) throw fail("invalid_input", `amountCents (${input.amountCents}) is not the items' sum (${total})`);
  const ref = refFor(input.ref, ctx.stepKey);
  const doc = input.customer.document.replace(/\D/g, "");
  const body = {
    natureza_operacao: input.natureOfOperation ?? "Venda de mercadoria",
    data_emissao: input.issuedAt ?? new Date().toISOString(),
    tipo_documento: 1,
    finalidade_emissao: 1,
    consumidor_final: input.finalConsumer === false ? 0 : 1,
    presenca_comprador: 2,
    cnpj_emitente: cnpj,
    nome_destinatario: input.customer.name,
    ...(doc.length === 14 ? { cnpj_destinatario: doc } : { cpf_destinatario: doc }),
    email_destinatario: input.customer.email,
    logradouro_destinatario: a.street,
    numero_destinatario: a.number,
    complemento_destinatario: a.complement,
    bairro_destinatario: a.district,
    municipio_destinatario: a.city,
    codigo_municipio_destinatario: a.cityCode,
    uf_destinatario: a.state,
    cep_destinatario: a.postalCode,
    indicador_inscricao_estadual_destinatario: 9,
    modalidade_frete: 9,
    valor_produtos: decimal(total),
    valor_total: decimal(total),
    items: input.items.map((i, n) => ({
      numero_item: n + 1,
      codigo_produto: i.code,
      descricao: i.description,
      codigo_ncm: i.ncm,
      cfop: i.cfop,
      unidade_comercial: i.unit ?? "UN",
      quantidade_comercial: i.quantity,
      valor_unitario_comercial: decimal(i.unitPriceCents),
      unidade_tributavel: i.unit ?? "UN",
      quantidade_tributavel: i.quantity,
      valor_unitario_tributavel: decimal(i.unitPriceCents),
      valor_bruto: decimal(gross[n]!),
      icms_origem: i.icmsOrigin ?? "0",
      icms_situacao_tributaria: i.icmsSituation ?? "102",
      pis_situacao_tributaria: i.pisSituation ?? "07",
      cofins_situacao_tributaria: i.cofinsSituation ?? "07",
    })),
  };
  return issue(ctx, "nfe", ref, body);
}
