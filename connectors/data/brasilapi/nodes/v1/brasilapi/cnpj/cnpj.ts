// brasilapi/cnpj@1: a Brazilian company by CNPJ on BrasilAPI, GET /api/cnpj/v1/{cnpj}. The answer is cut down to the
// fields that stay stable across BrasilAPI's sources; partners keep only name, role and since when (no documents).
import { type Ctx, cleanCnpj, get, text } from "../lib/client";

type Activity = { code: string; description: string };
type Output = {
  cnpj: string;
  legalName: string;
  tradeName: string | null;
  status: string | null;
  statusDate: string | null;
  openedAt: string | null;
  legalNature: string | null;
  size: string | null;
  shareCapital: number | null;
  mainActivity: Activity | null;
  secondaryActivities: Activity[];
  address: {
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    cep: string | null;
    ibgeCode: string | null;
  };
  partners: { name: string; role: string | null; since: string | null }[];
};

const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const code = (v: unknown): string | null => {
  const s = typeof v === "number" || typeof v === "string" ? String(v).replace(/\D/g, "") : "";
  return s && Number(s) !== 0 ? s.padStart(7, "0") : null; // BrasilAPI says "no secondary activity" as {codigo: 0}
};
const activity = (c: unknown, d: unknown): Activity | null => {
  const k = code(c);
  return k ? { code: k, description: text(d) ?? "" } : null;
};
const numberOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const idOrNull = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim()) ? String(v).trim() : null);

function street(b: any) {
  const kind = text(b.descricao_tipo_de_logradouro);
  const name = text(b.logradouro);
  if (!name) return kind;
  return kind && !name.toUpperCase().startsWith(kind.toUpperCase()) ? `${kind} ${name}` : name;
}

export default async function execute(input: { cnpj: string }, ctx: Ctx): Promise<Output> {
  const cnpj = cleanCnpj(input.cnpj);
  const b = await get(ctx, `/api/cnpj/v1/${cnpj}`);
  const cep = typeof b.cep === "string" || typeof b.cep === "number" ? String(b.cep).replace(/\D/g, "").padStart(8, "0") : "";
  return {
    cnpj,
    legalName: text(b.razao_social) ?? "",
    tradeName: text(b.nome_fantasia),
    status: text(b.descricao_situacao_cadastral),
    statusDate: date(b.data_situacao_cadastral),
    openedAt: date(b.data_inicio_atividade),
    legalNature: text(b.natureza_juridica),
    size: text(b.porte),
    shareCapital: numberOrNull(b.capital_social),
    mainActivity: activity(b.cnae_fiscal, b.cnae_fiscal_descricao),
    secondaryActivities: (Array.isArray(b.cnaes_secundarios) ? b.cnaes_secundarios : [])
      .map((a: any) => activity(a?.codigo, a?.descricao))
      .filter((a: Activity | null): a is Activity => a !== null),
    address: {
      street: street(b),
      number: text(b.numero),
      complement: text(b.complemento),
      neighborhood: text(b.bairro),
      city: text(b.municipio),
      state: text(b.uf),
      cep: cep && Number(cep) !== 0 ? cep : null,
      ibgeCode: idOrNull(b.codigo_municipio_ibge),
    },
    partners: (Array.isArray(b.qsa) ? b.qsa : [])
      .filter((p: any) => text(p?.nome_socio))
      .map((p: any) => ({ name: text(p.nome_socio)!, role: text(p.qualificacao_socio), since: date(p.data_entrada_sociedade) })),
  };
}
