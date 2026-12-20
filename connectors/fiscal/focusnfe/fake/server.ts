// A fake Focus NFe API v2 (NFS-e and NF-e: issue, read, cancel) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the focusnfe connection's apiBase and token)
// Answers follow Focus NFe's documented shapes: HTTP Basic with the token as user and an empty password, the note
// named by the caller's `ref`, issuing queued (status processando_autorizacao) and finished later, errors as
// {codigo, mensagem, erros?}, a known ref sent again refused with 422, cancel as DELETE with a justificativa of 15 to
// 255 characters answered at once (cancelado or erro_cancelamento). Money is in reais, decimal.
// authorize(kind, ref) and reject(kind, ref) stand for the city hall or SEFAZ finishing a queued note.
// loseNextAnswer() carries out the next request, then drops the connection; a test scripts 429, a 5xx or a drop.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-focusnfe-token-0123";
export type Kind = "nfse" | "nfe";
type Obj = Record<string, any>;

const refuse = (status: number, codigo: string, mensagem: string, erros?: Obj[]) =>
  Response.json(erros ? { codigo, mensagem, erros } : { codigo, mensagem }, { status });
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));
const cents = (x: unknown) => Math.round(Number(x) * 100);

function validNfse(b: Obj): string | null {
  if (!/^\d{14}$/.test(String(b.prestador?.cnpj ?? ""))) return "prestador.cnpj inválido";
  if (!b.prestador?.codigo_municipio) return "prestador.codigo_municipio não informado";
  if (!b.tomador?.cpf && !b.tomador?.cnpj) return "tomador.cpf ou tomador.cnpj deve ser informado";
  if (!b.tomador?.razao_social) return "tomador.razao_social não informado";
  if (!(Number(b.servico?.valor_servicos) > 0)) return "servico.valor_servicos deve ser maior que zero";
  if (!b.servico?.discriminacao) return "servico.discriminacao não informado";
  if (!b.servico?.item_lista_servico) return "servico.item_lista_servico não informado";
  return null;
}

function validNfe(b: Obj): string | null {
  if (!/^\d{14}$/.test(String(b.cnpj_emitente ?? ""))) return "cnpj_emitente inválido";
  if (!b.natureza_operacao) return "natureza_operacao não informado";
  if (!b.cpf_destinatario && !b.cnpj_destinatario) return "cpf_destinatario ou cnpj_destinatario deve ser informado";
  if (!Array.isArray(b.items) || !b.items.length) return "items deve ter ao menos um item";
  const sum = b.items.reduce((n: number, i: Obj) => n + cents(i.valor_bruto), 0);
  if (sum !== cents(b.valor_produtos) || sum !== cents(b.valor_total)) return "valor_total difere da soma dos itens";
  return null;
}

export function startFakeFocusNfe() {
  let seq = 0;
  let loseNext = false;
  const notes = new Map<string, Obj>(); // `${kind}:${ref}`
  const key = (kind: string, ref: string) => `${kind}:${ref}`;
  const base = () => http.url;

  function issue(kind: Kind, ref: string | null, b: Obj) {
    if (!ref) return refuse(400, "requisicao_invalida", "Parâmetro ref não informado");
    const known = notes.get(key(kind, ref));
    if (known && known.status !== "erro_autorizacao")
      return known.status === "processando_autorizacao"
        ? refuse(422, "em_processamento", "Nota fiscal já em processamento")
        : refuse(422, "already_processed", "Nota fiscal já autorizada");
    const problem = kind === "nfse" ? validNfse(b) : validNfe(b);
    if (problem) return refuse(422, "erro_validacao_schema", "Erro de validação", [{ codigo: "schema", mensagem: problem }]);
    const note: Obj =
      kind === "nfse"
        ? { cnpj_prestador: b.prestador.cnpj, ref, status: "processando_autorizacao", sent: b }
        : { cnpj_emitente: b.cnpj_emitente, ref, status: "processando_autorizacao", sent: b };
    notes.set(key(kind, ref), note);
    const { sent: _, ...answer } = note;
    return Response.json(answer, { status: 202 });
  }

  function read(kind: Kind, ref: string) {
    const note = notes.get(key(kind, ref));
    if (!note) return refuse(404, "nao_encontrado", "Nota fiscal não encontrada");
    const { sent: _, ...answer } = note;
    return Response.json(answer);
  }

  function cancel(kind: Kind, ref: string, b: Obj) {
    const note = notes.get(key(kind, ref));
    if (!note) return refuse(404, "nao_encontrado", "Nota fiscal não encontrada");
    const j = String(b.justificativa ?? "");
    if (j.length < 15 || j.length > 255) return refuse(400, "requisicao_invalida", "Justificativa deve ter de 15 a 255 caracteres");
    if (note.status !== "autorizado") return refuse(422, "nfe_nao_autorizada", "Nota fiscal não autorizada não pode ser cancelada");
    if (j.includes("PRAZO EXPIRADO"))
      return Response.json({ status: "erro_cancelamento", erros: [{ codigo: "E205", mensagem: "Prazo de cancelamento expirado" }] });
    note.status = "cancelado";
    note.caminho_xml_cancelamento = `/arquivos/${kind}/${ref}-can.xml`;
    return kind === "nfse"
      ? Response.json({ status: "cancelado" })
      : Response.json({ status_sefaz: "135", mensagem_sefaz: "Evento registrado e vinculado a NF-e", status: "cancelado", caminho_xml_cancelamento: note.caminho_xml_cancelamento });
  }

  function route(req: Recorded): Response {
    const m = /^\/v2\/(nfse|nfe)(?:\/([^/]+))?$/.exec(req.path);
    if (!m) return refuse(404, "nao_encontrado", "Recurso não encontrado");
    const kind = m[1] as Kind;
    const ref = m[2] ? decodeURIComponent(m[2]) : null;
    const b = req.body && typeof req.body === "object" ? req.body : {};
    if (!ref && req.method === "POST") return issue(kind, req.query.get("ref"), b);
    if (ref && req.method === "GET") return read(kind, ref);
    if (ref && req.method === "DELETE") return cancel(kind, ref, b);
    return refuse(405, "metodo_nao_permitido", "Método não permitido");
  }

  const http = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Basic ${btoa(`${FAKE_TOKEN}:`)}`)
      return refuse(401, "acesso_nao_autorizado", "Token de acesso inválido ou não informado");
    const res = route(req);
    if (loseNext) {
      loseNext = false;
      return dropped();
    }
    return res;
  });

  function authorize(kind: Kind, ref: string) {
    const note = notes.get(key(kind, ref));
    if (!note) throw new Error(`no ${kind} ${ref}`);
    const numero = String(++seq);
    if (kind === "nfse")
      Object.assign(note, {
        status: "autorizado", numero, codigo_verificacao: `CV${numero.padStart(6, "0")}`, data_emissao: "2026-12-20T10:00:00-03:00",
        url: `https://prefeitura.fake.test/nfse/${numero}`, url_danfse: `https://prefeitura.fake.test/danfse/${numero}.pdf`,
        caminho_xml_nota_fiscal: `/arquivos/nfse/${ref}.xml`,
      });
    else
      Object.assign(note, {
        status: "autorizado", status_sefaz: "100", mensagem_sefaz: "Autorizado o uso da NF-e", numero, serie: "1",
        chave_nfe: `NFe3526121234567800019955001${numero.padStart(9, "0")}1000000017`,
        caminho_xml_nota_fiscal: `/arquivos/nfe/${ref}-nfe.xml`, caminho_danfe: `/arquivos/nfe/${ref}.pdf`,
      });
    return note;
  }

  function reject(kind: Kind, ref: string) {
    const note = notes.get(key(kind, ref));
    if (!note) throw new Error(`no ${kind} ${ref}`);
    Object.assign(note, { status: "erro_autorizacao", erros: [{ codigo: "E160", mensagem: "Inscrição municipal do prestador não confere", correcao: null }] });
    return note;
  }

  return {
    ...http,
    notes,
    authorize,
    reject,
    sent: (kind: Kind, ref: string) => notes.get(key(kind, ref))?.sent,
    base,
    // The next API request is carried out, then its answer is lost: the client sees a dropped connection.
    loseNextAnswer: () => void (loseNext = true),
    reset: () => {
      http.reset();
      notes.clear();
      loseNext = false;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeFocusNfe();
  console.log(`fake Focus NFe on ${fake.url}  (token: ${FAKE_TOKEN})`);
}
