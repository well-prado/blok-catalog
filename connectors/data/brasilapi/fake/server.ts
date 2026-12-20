// A fake BrasilAPI (CEP v2, CNPJ v1, banks v1, feriados v1) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL: bind it as the brasilapi connection's apiBase)
// Answers follow BrasilAPI's documented shapes; errors are {message, type, name}. A test scripts 429, 5xx or a drop.
import { startFakeHttp } from "../../../../kit/fake-http";

export const KNOWN_CEP = "01001000"; // with coordinates
export const CITY_CEP = "78175000"; // a whole-city CEP: no street, no neighborhood, no coordinates
export const KNOWN_CNPJ = "19131243000197";

const refuse = (status: number, message: string, type: string, name = "BadRequestError") =>
  Response.json({ message, type, name }, { status });

const CEPS: Record<string, unknown> = {
  [KNOWN_CEP]: {
    cep: KNOWN_CEP,
    state: "SP",
    city: "São Paulo",
    neighborhood: "Sé",
    street: "Praça da Sé",
    service: "open-cep",
    location: { type: "Point", coordinates: { longitude: "-46.6339", latitude: "-23.5507" } },
  },
  [CITY_CEP]: {
    cep: CITY_CEP,
    state: "MT",
    city: "Poconé",
    neighborhood: null,
    street: null,
    service: "correios",
    location: { type: "Point", coordinates: {} },
  },
};

export const CNPJ_BODY = {
  cnpj: KNOWN_CNPJ,
  razao_social: "OPEN KNOWLEDGE BRASIL",
  nome_fantasia: "REDE PELO CONHECIMENTO LIVRE",
  situacao_cadastral: 2,
  descricao_situacao_cadastral: "ATIVA",
  data_situacao_cadastral: "2013-10-03",
  data_inicio_atividade: "2013-10-03",
  codigo_natureza_juridica: 3999,
  natureza_juridica: "Associação Privada",
  porte: "DEMAIS",
  capital_social: 0,
  cnae_fiscal: 9430800,
  cnae_fiscal_descricao: "Atividades de associações de defesa de direitos sociais",
  cnaes_secundarios: [
    { codigo: 9493600, descricao: "Atividades de organizações associativas ligadas à cultura e à arte" },
    { codigo: 0, descricao: "" },
  ],
  descricao_tipo_de_logradouro: "ALAMEDA",
  logradouro: "FRANCA",
  numero: "144",
  complemento: "APT   34",
  bairro: "JARDIM PAULISTA",
  cep: "01422000",
  uf: "SP",
  municipio: "SAO PAULO",
  codigo_municipio_ibge: 3550308,
  ddd_telefone_1: "1123851939",
  email: null,
  opcao_pelo_simples: false,
  qsa: [
    {
      identificador_de_socio: 2,
      nome_socio: "NATALIA MAZOTTE CORTEZ",
      cnpj_cpf_do_socio: "***059967**",
      qualificacao_socio: "Presidente",
      data_entrada_sociedade: "2019-02-14",
      faixa_etaria: "Entre 31 a 40 anos",
    },
  ],
};

export const BANKS = [
  { ispb: "00000000", name: "BCO DO BRASIL S.A.", code: 1, fullName: "Banco do Brasil S.A." },
  { ispb: "00000208", name: "BRB - BCO DE BRASILIA S.A.", code: 70, fullName: "BRB - BANCO DE BRASILIA S.A." },
  { ispb: "00038121", name: "Selic", code: null, fullName: "Banco Central do Brasil - Selic" },
];

const HOLIDAYS = (year: number) => [
  { date: `${year}-01-01`, name: "Confraternização mundial", type: "national" },
  { date: `${year}-04-21`, name: "Tiradentes", type: "national" },
  { date: `${year}-12-25`, name: "Natal", type: "national" },
];

export function startFakeBrasilApi() {
  return startFakeHttp((req) => {
    if (req.method !== "GET") return refuse(405, "Method not allowed", "method_not_allowed");
    let m = /^\/api\/cep\/v2\/([^/]+)$/.exec(req.path);
    if (m) {
      if (!/^\d{8}$/.test(m[1]!)) return refuse(400, "CEP deve conter exatamente 8 caracteres.", "validation_error", "CepPromiseError");
      const found = CEPS[m[1]!];
      return found
        ? Response.json(found)
        : refuse(404, "Todos os serviços de CEP retornaram erro.", "service_error", "CepPromiseError");
    }
    m = /^\/api\/cnpj\/v1\/([^/]+)$/.exec(req.path);
    if (m) {
      return m[1] === KNOWN_CNPJ
        ? Response.json(CNPJ_BODY)
        : refuse(404, `CNPJ ${m[1]} não encontrado.`, "not_found", "NotFoundError");
    }
    if (req.path === "/api/banks/v1") return Response.json(BANKS);
    m = /^\/api\/feriados\/v1\/(\d+)$/.exec(req.path);
    if (m) {
      const year = Number(m[1]);
      return year >= 1900 && year <= 2199
        ? Response.json(HOLIDAYS(year))
        : refuse(404, "Ano fora do intervalo suportado entre 1900 e 2199.", "feriados_range_error", "NotFoundError");
    }
    return refuse(404, "Not Found", "not_found", "NotFoundError");
  });
}

if (import.meta.main) {
  const fake = startFakeBrasilApi();
  console.log(`fake BrasilAPI on ${fake.url}`);
}
