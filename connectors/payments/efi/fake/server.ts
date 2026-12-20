// A fake Efí Pix API (OAuth, cob, loc QR code, received Pix, devolução) on the shared fake-http kit, for this
// connector's tests. Plain HTTP: the real API demands mTLS with the account's certificate, which this fake does not
// exercise (tests/efi.test.ts checks the certificate is handed to fetch on an https apiBase).
// Run alone: bun fake/server.ts   (prints its URL and credentials, to bind as the efi connection's fields)
// Shapes follow Efí's docs (dev.efipay.com.br/docs/api-pix, 2026-12) and the BCB Pix API they implement: POST
// /oauth/token with Basic client_id:client_secret -> {access_token, token_type: "Bearer", expires_in: 3600, scope};
// PUT /v2/cob/:txid -> 201 cob {calendario, txid, revisao, loc, location, status, valor.original "123.45", chave,
// pixCopiaECola}; GET /v2/loc/:id/qrcode -> {qrcode, imagemQrcode, linkVisualizacao}; GET /v2/pix/:e2eId; PUT
// /v2/pix/:e2eId/devolucao/:id -> 201 {id, rtrId, valor, horario.solicitacao, status: EM_PROCESSAMENTO}. Errors are
// {nome, mensagem}; a txid or devolução id used before is 409. As Efí's sandbox does, a R$ 0,01 refund is NAO_REALIZADO.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_CLIENT_ID = "Client_Id_fake_catalog";
export const FAKE_CLIENT_SECRET = "Client_Secret_fake_catalog";
export const FAKE_PIX_KEY = "efipay@example.com";
export const FAKE_NOW = "2026-12-17T13:00:00.000Z";

type Obj = Record<string, any>;
const err = (status: number, nome: string, mensagem: string) => Response.json({ nome, mensagem }, { status });
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));
const VALOR = /^\d{1,10}\.\d{2}$/;
const cents = (v: string) => Number(v.split(".")[0]) * 100 + Number(v.split(".")[1]);
const valor = (c: number) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;

export function startFakeEfi() {
  let seq = 0;
  let loseNext = 0;
  let tokens = new Set<string>();
  const cobs = new Map<string, Obj>();
  const pixes = new Map<string, Obj>(); // by endToEndId
  const locs = new Map<number, string>(); // loc id -> txid

  function token(req: Recorded) {
    // Any FAKE_CLIENT_ID or FAKE_CLIENT_ID_<n> (a test's own client, so the handlers' kept token never crosses tests).
    const [id, secret] = Buffer.from(/^Basic (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "", "base64").toString().split(":");
    if (!new RegExp(`^${FAKE_CLIENT_ID}(_\\d+)?$`).test(id ?? "") || secret !== FAKE_CLIENT_SECRET)
      return err(401, "invalid_client", "Invalid or inactive credentials");
    if (req.body?.grant_type !== "client_credentials") return err(400, "invalid_request", "grant_type must be client_credentials");
    const t = `fake_access_token_${++seq}`;
    tokens.add(t);
    return Response.json({ access_token: t, token_type: "Bearer", expires_in: 3600, scope: "cob.read cob.write pix.read pix.write" });
  }

  function putCob(txid: string, b: Obj) {
    if (!/^[a-zA-Z0-9]{26,35}$/.test(txid)) return err(400, "valor_invalido", "Campo txid não respeita o schema.");
    if (cobs.has(txid)) return err(409, "txid_duplicado", "Campo txid informado já foi utilizado em outra cobrança.");
    if (!VALOR.test(b.valor?.original ?? "") || cents(b.valor.original) < 1) return err(400, "valor_invalido", "Campo valor.original não respeita o schema.");
    if (b.chave !== FAKE_PIX_KEY) return err(400, "chave_invalida", "A chave informada não pertence ao recebedor.");
    if (b.devedor && !b.devedor.nome) return err(400, "valor_invalido", "Campo devedor.nome é obrigatório quando cpf ou cnpj é informado.");
    const locId = 700 + ++seq;
    locs.set(locId, txid);
    const location = `qrcodes-pix.fake.efipay.com.br/v2/${txid.slice(0, 20)}`;
    const cob: Obj = {
      calendario: { criacao: FAKE_NOW, expiracao: b.calendario?.expiracao ?? 86400 },
      txid,
      revisao: 0,
      loc: { id: locId, location, tipoCob: "cob" },
      location,
      status: "ATIVA",
      ...(b.devedor ? { devedor: b.devedor } : {}),
      valor: { original: b.valor.original },
      chave: b.chave,
      ...(b.solicitacaoPagador ? { solicitacaoPagador: b.solicitacaoPagador } : {}),
      pixCopiaECola: `00020101021226830014BR.GOV.BCB.PIX2561${location}5204000053039865802BR5905EFIPAY6008SAOPAULO62070503***6304ABCD`,
    };
    cobs.set(txid, cob);
    return Response.json(cob, { status: 201 });
  }

  function devolucao(e2e: string, id: string, b: Obj) {
    const pix = pixes.get(e2e);
    if (!pix) return err(404, "pix_nao_encontrado", "Pix não encontrado para o e2eid informado.");
    if (!/^[a-zA-Z0-9]{1,35}$/.test(id)) return err(400, "valor_invalido", "Campo id não respeita o schema.");
    if ((pix.devolucoes ?? []).some((d: Obj) => d.id === id)) return err(409, "id_devolucao_duplicado", "Id de devolução já utilizado.");
    if (!VALOR.test(b.valor ?? "")) return err(400, "valor_invalido", "Campo valor não respeita o schema.");
    const done = (pix.devolucoes ?? []).filter((d: Obj) => d.status !== "NAO_REALIZADO").reduce((n: number, d: Obj) => n + cents(d.valor), 0);
    if (cents(b.valor) > cents(pix.valor) - done) return err(400, "valor_devolucao_atingido", "Valor da devolução é maior que o valor disponível.");
    const dev = { id, rtrId: `D${String(++seq).padStart(31, "0")}`, valor: b.valor, horario: { solicitacao: FAKE_NOW }, status: b.valor === "0.01" ? "NAO_REALIZADO" : "EM_PROCESSAMENTO" };
    pix.devolucoes = [...(pix.devolucoes ?? []), dev];
    return Response.json(dev, { status: 201 });
  }

  function route(req: Recorded): Response {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const p = req.path.split("/").filter(Boolean); // ["v2", "cob", txid] ...
    if (p[0] !== "v2") return err(404, "recurso_nao_encontrado", "Recurso não encontrado.");
    if (p[1] === "cob" && p.length === 3 && req.method === "PUT") return putCob(p[2]!, b);
    if (p[1] === "cob" && p.length === 3 && req.method === "GET") {
      const cob = cobs.get(p[2]!);
      return cob ? Response.json(cob) : err(404, "cobranca_nao_encontrada", "Nenhuma cobrança encontrada para o txid informado.");
    }
    if (p[1] === "loc" && p.length === 4 && p[3] === "qrcode" && req.method === "GET") {
      const txid = locs.get(Number(p[2]));
      if (!txid) return err(404, "location_nao_encontrada", "Location não encontrada para o id informado.");
      const cob = cobs.get(txid)!;
      return Response.json({ qrcode: cob.pixCopiaECola, imagemQrcode: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", linkVisualizacao: `https://fake.efipay.com.br/cob/pagar/${txid}` });
    }
    if (p[1] === "pix" && p.length === 3 && req.method === "GET") {
      const pix = pixes.get(p[2]!);
      return pix ? Response.json(pix) : err(404, "pix_nao_encontrado", "Pix não encontrado para o e2eid informado.");
    }
    if (p[1] === "pix" && p.length === 5 && p[3] === "devolucao" && req.method === "PUT") return devolucao(p[2]!, p[4]!, b);
    if (p[1] === "pix" && p.length === 5 && p[3] === "devolucao" && req.method === "GET") {
      const dev = (pixes.get(p[2]!)?.devolucoes ?? []).find((d: Obj) => d.id === p[4]);
      return dev ? Response.json(dev) : err(404, "devolucao_nao_encontrada", "Devolução não encontrada.");
    }
    return err(404, "recurso_nao_encontrado", "Recurso não encontrado.");
  }

  // The payer pays a cob: a Pix arrives, and the cob is CONCLUIDA with it in `pix`.
  function pay(txid: string) {
    const cob = cobs.get(txid);
    if (!cob) return err(404, "cobranca_nao_encontrada", "Nenhuma cobrança encontrada para o txid informado.");
    const e2e = `E09089356202612171300${String(++seq).padStart(11, "0")}`;
    const pix = { endToEndId: e2e, txid, chave: cob.chave, valor: cob.valor.original, horario: FAKE_NOW, infoPagador: "pago", devolucoes: [] as Obj[] };
    pixes.set(e2e, pix);
    cob.status = "CONCLUIDA";
    cob.pix = [pix]; // the same object: a devolução shows in the cob too
    return Response.json(pix);
  }

  const http = startFakeHttp((req) => {
    const paid = /^\/__fake\/cob\/([^/]+)\/pay$/.exec(req.path);
    if (paid) return pay(paid[1]!);
    let res: Response;
    if (req.path === "/oauth/token" && req.method === "POST") res = token(req);
    else {
      const bearer = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
      res = bearer && tokens.has(bearer) ? route(req) : err(401, "nao_autorizado", "Token de acesso inválido ou expirado.");
    }
    if (loseNext > 0 && req.path !== "/oauth/token") {
      loseNext--;
      return dropped();
    }
    return res;
  });

  return {
    ...http,
    cobs,
    pixes,
    // The next API requests (not token requests) are carried out, then their answers are lost.
    loseNextAnswer: (times = 1) => void (loseNext = times),
    // Every access token so far stops working, as one that expired would.
    expireTokens: () => void (tokens = new Set()),
    pay: (txid: string) => fetch(`${http.url}/__fake/cob/${txid}/pay`, { method: "POST" }).then((r) => r.json()),
    reset: () => {
      http.reset();
      cobs.clear();
      pixes.clear();
      locs.clear();
      tokens = new Set();
      loseNext = 0;
      seq = 0;
    },
  };
}

export { cents as valorToCents, valor as centsToValor };

if (import.meta.main) {
  const fake = startFakeEfi();
  console.log(`fake Efí Pix API on ${fake.url}  (clientId ${FAKE_CLIENT_ID}, clientSecret ${FAKE_CLIENT_SECRET}, pixKey ${FAKE_PIX_KEY})`);
}
