// A fake Correios CWS API (token by posting card, preço, prazo, rastro) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and credentials: bind them as the correios
// connection's apiBase, user, accessCode, postingCard)
// Answers follow the CWS shapes: the token {token, expiraEm, cartaoPostagem: {numero, contrato, dr}}, preço
// {coProduto, pcFinal: "25,60", ...}, prazo {coProduto, prazoEntrega, dataMaxima}, rastro {objetos: [{codObjeto,
// eventos}]} or {objetos: [{codObjeto, mensagem: "SRO-020: ..."}]}; errors {msgs: [..]}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_USER = "loja-teste";
export const FAKE_CODE = "fake-correios-access-code";
export const FAKE_CARD = "0067599079";
export const CONTRACT = "9912208555";
export const DR = 20;
export const PRICES: Record<string, string> = { "03220": "25,60", "03298": "1.019,90" };
export const DAYS: Record<string, number> = { "03220": 1, "03298": 6 };
export const OBJECT = "AA123456789BR";

const refuse = (status: number, ...msgs: string[]) => Response.json({ msgs, date: "2026-12-20T12:00:00", method: "GET", causa: msgs[0] }, { status });

export function startFakeCorreios() {
  let n = 0;
  const valid = new Set<string>();
  const fake = startFakeHttp((req) => {
    if (req.path === "/token/v1/autentica/cartaopostagem" && req.method === "POST") {
      if (req.headers.get("authorization") !== `Basic ${btoa(`${FAKE_USER}:${FAKE_CODE}`)}`) return refuse(401, "GTW-006: Usuário ou senha inválidos.");
      if (req.body?.numero !== FAKE_CARD) return refuse(400, "GTW-012: Cartão de postagem inválido.");
      const token = `fake-correios-jwt-${++n}`;
      valid.add(token);
      return Response.json(
        {
          ambiente: "PRODUCAO",
          id: FAKE_USER,
          perfil: "PJ",
          cnpj: "12345678000190",
          cartaoPostagem: { numero: FAKE_CARD, contrato: CONTRACT, dr: DR, api: [34, 35, 87] },
          emissao: "2026-12-20T12:00:00",
          expiraEm: "2099-12-31T23:59:59",
          token,
        },
        { status: 201 },
      );
    }
    const bearer = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!valid.has(bearer)) return refuse(401, "GTW-001: Token inválido ou expirado.");
    let m = /^\/(preco|prazo)\/v1\/nacional\/(\d{5})$/.exec(req.path);
    if (m && req.method === "GET") {
      const co = m[2]!;
      const q = req.query;
      if (!/^\d{8}$/.test(q.get("cepOrigem") ?? "") || !/^\d{8}$/.test(q.get("cepDestino") ?? "")) return refuse(400, "PRC-100: CEP inválido.");
      if (!(co in PRICES)) return refuse(400, `PRC-102: Produto ${co} não disponível para o contrato.`);
      if (m[1] === "prazo") return Response.json({ coProduto: co, prazoEntrega: DAYS[co], dataMaxima: "2026-12-29T23:59:00", entregaDomiciliar: "S", entregaSabado: "N" });
      if (q.get("nuContrato") !== CONTRACT || q.get("nuDR") !== String(DR)) return refuse(400, "PRC-110: Contrato não informado.");
      if (!q.get("psObjeto")) return refuse(400, "PRC-104: Peso não informado.");
      return Response.json({ coProduto: co, pcBase: PRICES[co], pcBaseGeral: PRICES[co], peVariacao: "0,0000", pcReferencia: PRICES[co], psCobrado: q.get("psObjeto"), pcFinal: PRICES[co] });
    }
    m = /^\/srorastro\/v1\/objetos\/([A-Z0-9]+)$/.exec(req.path);
    if (m && req.method === "GET") {
      if (m[1] !== OBJECT)
        return Response.json({ versao: "1.0.0", quantidade: 1, objetos: [{ codObjeto: m[1], mensagem: "SRO-020: Objeto não encontrado na base de dados dos Correios." }] });
      return Response.json({
        versao: "1.0.0",
        quantidade: 1,
        objetos: [
          {
            codObjeto: OBJECT,
            tipoPostal: { sigla: "AA", descricao: "ETIQUETA LÓGICA SEDEX", categoria: "SEDEX" },
            dtPrevista: "2026-12-22T23:59:59",
            eventos: [
              { codigo: "BDE", tipo: "01", dtHrCriado: "2026-12-21T14:05:00", descricao: "Objeto entregue ao destinatário", unidade: { tipo: "Unidade de Distribuição", endereco: { cidade: "RIO DE JANEIRO", uf: "RJ" } } },
              { codigo: "OEC", tipo: "01", dtHrCriado: "2026-12-21T08:10:00", descricao: "Objeto saiu para entrega ao destinatário", unidade: { tipo: "Unidade de Distribuição", endereco: { cidade: "RIO DE JANEIRO", uf: "RJ" } } },
              { codigo: "PO", tipo: "01", dtHrCriado: "2026-12-20T16:30:00", descricao: "Objeto postado", detalhe: "Postado depois do horário limite", unidade: { tipo: "Agência dos Correios", endereco: { cidade: "SAO PAULO", uf: "SP" } } },
            ],
          },
        ],
      });
    }
    return refuse(404, "Recurso não encontrado.");
  });
  // Forgets every token the fake made, as an expiry does: the next call with a kept token gets a 401.
  const expireTokens = () => valid.clear();
  return Object.assign(fake, { expireTokens });
}

if (import.meta.main) {
  const fake = startFakeCorreios();
  console.log(`fake Correios on ${fake.url}  (user: ${FAKE_USER}, accessCode: ${FAKE_CODE}, postingCard: ${FAKE_CARD}, object: ${OBJECT})`);
}
