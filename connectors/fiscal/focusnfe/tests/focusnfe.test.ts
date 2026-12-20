// The focusnfe nodes against the fake Focus NFe API v2: one test per behaviour their contracts promise.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeFocusNfe } from "../fake/server";
import cancelContract from "../nodes/v1/focusnfe/cancel/cancel.contract.json";
import cancel from "../nodes/v1/focusnfe/cancel/cancel";
import getContract from "../nodes/v1/focusnfe/get/get.contract.json";
import get from "../nodes/v1/focusnfe/get/get";
import nfeContract from "../nodes/v1/focusnfe/issue-nfe/issue-nfe.contract.json";
import issueNfe from "../nodes/v1/focusnfe/issue-nfe/issue-nfe";
import nfseContract from "../nodes/v1/focusnfe/issue-nfse/issue-nfse.contract.json";
import issueNfse from "../nodes/v1/focusnfe/issue-nfse/issue-nfse";
import { baseUrl, refFor } from "../nodes/v1/focusnfe/lib/client";

const fake = startFakeFocusNfe();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ISSUER = { cnpj: "12345678000199", inscricaoMunicipal: "123456", codigoMunicipio: "3550308" };
const conn = (over: Record<string, unknown> = {}) => ({ focusnfe: { token: FAKE_TOKEN, apiBase: fake.url, ...ISSUER, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:nfse", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const replay = (over: Record<string, unknown> = {}) => ctx({ attempt: 2, stepStarts: 2, ...over });
const AUTH = `Basic ${btoa(`${FAKE_TOKEN}:`)}`;

const customer = { name: "Ana Souza", document: "12345678909", email: "ana@example.com" };
const address = { street: "Rua das Flores", number: "100", district: "Centro", cityCode: "3550308", city: "São Paulo", state: "SP", postalCode: "01001000" };
const nfse = (over: Record<string, unknown> = {}) => ({
  amountCents: 4990,
  service: { description: "Assinatura mensal do plano Pro", serviceCode: "0107", issRate: 5 },
  customer,
  ...over,
});
const nfe = (over: Record<string, unknown> = {}) => ({
  amountCents: 3 * 1990 + 4500,
  items: [
    { code: "SKU-1", description: "Caneca", ncm: "69120000", cfop: "5102", quantity: 3, unitPriceCents: 1990 },
    { code: "SKU-2", description: "Camiseta", ncm: "61091000", cfop: "5102", quantity: 1, unitPriceCents: 4500, unit: "PC" },
  ],
  customer: { ...customer, address },
  ...over,
});

const ALL = [nfseContract, nfeContract, getContract, cancelContract];
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  expect(String(e.message)).not.toContain(btoa(`${FAKE_TOKEN}:`));
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

test("every contract implements its fiscal interface and keeps every object closed", () => {
  expect(nfseContract.implements).toBe("fiscal/issue@1");
  expect(nfeContract.implements).toBe("fiscal/issue@1");
  expect(getContract.implements).toBe("fiscal/get@1");
  expect(cancelContract.implements).toBe("fiscal/cancel@1");
  const closed = (s: any): boolean =>
    !s || typeof s !== "object" ? true : s.type === "object" ? s.additionalProperties === false && Object.values(s.properties ?? {}).every(closed) : s.type === "array" ? closed(s.items) : true;
  for (const c of ALL) expect(closed(c.input) && closed(c.output)).toBe(true);
});

describe("focusnfe/issue-nfse@1", () => {
  test("sends one POST /v2/nfse?ref=<step ref> with Basic auth, the amount as an exact decimal, and answers processing", async () => {
    const out = await issueNfse(nfse(), ctx());
    const ref = refFor(undefined, "run_1:nfse");
    expect(out).toEqual({ id: ref, kind: "nfse", status: "processing", providerStatus: "processando_autorizacao", number: null, verificationCode: null, accessKey: null, pdfUrl: null, xmlUrl: null, messages: [] });
    fitsContract(out, nfseContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r.method).toBe("POST");
    expect(r.path).toBe("/v2/nfse");
    expect(r.query.get("ref")).toBe(ref);
    expect(r.headers.get("authorization")).toBe(AUTH);
    expect(r.body).toMatchObject({
      natureza_operacao: "1",
      optante_simples_nacional: false,
      prestador: { cnpj: ISSUER.cnpj, inscricao_municipal: ISSUER.inscricaoMunicipal, codigo_municipio: ISSUER.codigoMunicipio },
      tomador: { cpf: "12345678909", razao_social: "Ana Souza", email: "ana@example.com" },
      servico: { valor_servicos: 49.9, discriminacao: "Assinatura mensal do plano Pro", item_lista_servico: "0107", aliquota: 5, iss_retido: false },
    });
    expect(typeof r.body.data_emissao).toBe("string");
  });

  test("the ref is stable for a step key and safe in a URL", () => {
    expect(refFor(undefined, "run_1:nfse")).toBe(refFor(undefined, "run_1:nfse"));
    expect(refFor(undefined, "run_1:nfse")).not.toBe(refFor(undefined, "run_1:other"));
    expect(refFor(undefined, "run_1:nfse")).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
    expect(refFor("pedido-42", "run_1:nfse")).toBe("pedido-42");
  });

  test("centavos convert exactly, with no float drift", async () => {
    for (const [cents, reais] of [[1005, 10.05], [1, 0.01], [100000001, 1000000.01], [29, 0.29]] as const) {
      fake.reset();
      await issueNfse(nfse({ amountCents: cents }), ctx({ stepKey: `run_${cents}:nfse` }));
      expect(fake.requests[0]!.body.servico.valor_servicos).toBe(reais);
    }
  });

  test("a CNPJ customer with an address and an explicit issuer and ref", async () => {
    const out = await issueNfse(
      nfse({ ref: "pedido-42", customer: { name: "Loja X Ltda", document: "98765432000110", address }, issuer: { cnpj: "11222333000181", municipalRegistration: "999", municipalCode: "3304557" }, service: { description: "Consultoria", serviceCode: "1701", municipalTaxCode: "170101", issWithheld: true } }),
      ctx(),
    );
    expect(out.id).toBe("pedido-42");
    const b = fake.requests[0]!.body;
    expect(fake.requests[0]!.query.get("ref")).toBe("pedido-42");
    expect(b.prestador).toEqual({ cnpj: "11222333000181", inscricao_municipal: "999", codigo_municipio: "3304557" });
    expect(b.tomador).toEqual({
      cnpj: "98765432000110", razao_social: "Loja X Ltda",
      endereco: { logradouro: "Rua das Flores", numero: "100", bairro: "Centro", codigo_municipio: "3550308", uf: "SP", cep: "01001000" },
    });
    expect(b.servico).toMatchObject({ codigo_tributario_municipio: "170101", iss_retido: true });
  });

  test("municipalCode (fiscal/issue@1) names the issuer's city", async () => {
    await issueNfse(nfse({ municipalCode: "4106902" }), ctx());
    expect(fake.requests[0]!.body.prestador.codigo_municipio).toBe("4106902");
  });

  test("a replayed step whose first answer was lost reads the note by ref and sends nothing again", async () => {
    fake.loseNextAnswer();
    const e = await failure(issueNfse(nfse(), ctx()), nfseContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(nfseContract.retryable).toContain("upstream_unavailable");
    const out = await issueNfse(nfse(), replay());
    expect(out).toMatchObject({ status: "processing", id: refFor(undefined, "run_1:nfse") });
    expect(fake.requestsTo("/v2/nfse", "POST")).toHaveLength(1);
  });

  test("a replayed step that never reached Focus sends it then", async () => {
    const out = await issueNfse(nfse(), replay());
    expect(out.status).toBe("processing");
    expect(fake.requests.map((r) => r.method)).toEqual(["GET", "POST"]);
  });

  test("a ref Focus already has (422) answers that note instead of failing", async () => {
    await issueNfse(nfse(), ctx());
    fake.authorize("nfse", refFor(undefined, "run_1:nfse"));
    const out = await issueNfse(nfse(), ctx());
    expect(out).toMatchObject({ status: "authorized", number: "1" });
    expect(fake.requestsTo("/v2/nfse", "POST")).toHaveLength(2);
  });

  test("a 422 validation error is invalid_input with Focus's message", async () => {
    const e = await failure(issueNfse(nfse({ service: { description: "x", serviceCode: "" } }), ctx()), nfseContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("item_lista_servico");
  });

  test("no issuer in the input or the connection: invalid_input, nothing sent", async () => {
    const e = await failure(issueNfse(nfse(), ctx({ connections: { focusnfe: { token: FAKE_TOKEN, apiBase: fake.url } } })), nfseContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run with no ref: invalid_input (nothing would make a retry idempotent)", async () => {
    const e = await failure(issueNfse(nfse(), ctx({ stepKey: null, stepStarts: null })), nfseContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("focusnfe/issue-nfe@1", () => {
  test("sends the products, the destinatário and totals as exact decimals", async () => {
    const out = await issueNfe(nfe(), ctx({ stepKey: "run_1:nfe" }));
    expect(out).toMatchObject({ kind: "nfe", status: "processing", id: refFor(undefined, "run_1:nfe") });
    fitsContract(out, nfeContract);
    const r = fake.requests[0]!;
    expect(r.path).toBe("/v2/nfe");
    expect(r.query.get("ref")).toBe(refFor(undefined, "run_1:nfe"));
    expect(r.body).toMatchObject({
      cnpj_emitente: ISSUER.cnpj,
      natureza_operacao: "Venda de mercadoria",
      tipo_documento: 1,
      finalidade_emissao: 1,
      consumidor_final: 1,
      nome_destinatario: "Ana Souza",
      cpf_destinatario: "12345678909",
      email_destinatario: "ana@example.com",
      logradouro_destinatario: "Rua das Flores",
      numero_destinatario: "100",
      bairro_destinatario: "Centro",
      municipio_destinatario: "São Paulo",
      codigo_municipio_destinatario: "3550308",
      uf_destinatario: "SP",
      cep_destinatario: "01001000",
      indicador_inscricao_estadual_destinatario: 9,
      modalidade_frete: 9,
      valor_produtos: 104.7,
      valor_total: 104.7,
    });
    expect(r.body.items).toEqual([
      { numero_item: 1, codigo_produto: "SKU-1", descricao: "Caneca", codigo_ncm: "69120000", cfop: "5102", unidade_comercial: "UN", quantidade_comercial: 3, valor_unitario_comercial: 19.9, unidade_tributavel: "UN", quantidade_tributavel: 3, valor_unitario_tributavel: 19.9, valor_bruto: 59.7, icms_origem: "0", icms_situacao_tributaria: "102", pis_situacao_tributaria: "07", cofins_situacao_tributaria: "07" },
      { numero_item: 2, codigo_produto: "SKU-2", descricao: "Camiseta", codigo_ncm: "61091000", cfop: "5102", unidade_comercial: "PC", quantidade_comercial: 1, valor_unitario_comercial: 45, unidade_tributavel: "PC", quantidade_tributavel: 1, valor_unitario_tributavel: 45, valor_bruto: 45, icms_origem: "0", icms_situacao_tributaria: "102", pis_situacao_tributaria: "07", cofins_situacao_tributaria: "07" },
    ]);
  });

  test("amountCents that is not the items' sum: invalid_input, nothing sent", async () => {
    const e = await failure(issueNfe(nfe({ amountCents: 1 }), ctx()), nfeContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a destinatário without address or city name: invalid_input, nothing sent", async () => {
    for (const c of [customer, { ...customer, address: { ...address, city: undefined } }]) {
      const e = await failure(issueNfe(nfe({ customer: c }), ctx()), nfeContract);
      expect(e.code).toBe("invalid_input");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a replayed step reads the NF-e first and answers it", async () => {
    await issueNfe(nfe(), ctx({ stepKey: "run_1:nfe" }));
    fake.authorize("nfe", refFor(undefined, "run_1:nfe"));
    const out = await issueNfe(nfe(), replay({ stepKey: "run_1:nfe" }));
    expect(out).toMatchObject({ status: "authorized", number: "1" });
    expect(fake.requestsTo("/v2/nfe", "POST")).toHaveLength(1);
  });
});

describe("focusnfe/get@1", () => {
  test("an NFS-e in the queue, then authorized: number, code, DANFSE and absolute XML url", async () => {
    const { id } = await issueNfse(nfse(), ctx());
    expect(await get({ id }, ctx())).toMatchObject({ status: "processing", number: null });
    fake.authorize("nfse", id);
    const out = await get({ id }, ctx());
    expect(out).toEqual({
      id, kind: "nfse", status: "authorized", providerStatus: "autorizado", number: "1", verificationCode: "CV000001", accessKey: null,
      pdfUrl: "https://prefeitura.fake.test/danfse/1.pdf", xmlUrl: `${fake.url}/arquivos/nfse/${id}.xml`, messages: [],
    });
    fitsContract(out, getContract);
    expect(fake.requests.at(-1)).toMatchObject({ method: "GET", path: `/v2/nfse/${id}` });
  });

  test("an NF-e authorized: the 44-digit access key, DANFE and XML", async () => {
    const { id } = await issueNfe(nfe(), ctx({ stepKey: "run_1:nfe" }));
    fake.authorize("nfe", id);
    const out = await get({ id, kind: "nfe" }, ctx());
    expect(out).toMatchObject({ kind: "nfe", status: "authorized", number: "1", pdfUrl: `${fake.url}/arquivos/nfe/${id}.pdf`, xmlUrl: `${fake.url}/arquivos/nfe/${id}-nfe.xml` });
    expect(out.accessKey).toMatch(/^\d{44}$/);
  });

  test("a rejected note answers rejected with the city hall's messages", async () => {
    const { id } = await issueNfse(nfse(), ctx());
    fake.reject("nfse", id);
    expect(await get({ id }, ctx())).toMatchObject({ status: "rejected", providerStatus: "erro_autorizacao", messages: ["E160: Inscrição municipal do prestador não confere"] });
  });

  test("an unknown ref is not_found", async () => {
    expect((await failure(get({ id: "nope" }, ctx()), getContract)).code).toBe("not_found");
  });
});

describe("focusnfe/cancel@1", () => {
  const REASON = "Pedido cancelado pelo cliente";
  async function authorized() {
    const { id } = await issueNfse(nfse(), ctx());
    fake.authorize("nfse", id);
    fake.requests.length = 0;
    return id;
  }

  test("an authorized NFS-e: DELETE with the justificativa, answered cancelled", async () => {
    const id = await authorized();
    const out = await cancel({ id, reason: REASON }, ctx());
    expect(out).toEqual({ id, status: "cancelled", providerStatus: "cancelado", xmlUrl: null, messages: [] });
    fitsContract(out, cancelContract);
    expect(fake.requests[0]).toMatchObject({ method: "DELETE", path: `/v2/nfse/${id}`, body: { justificativa: REASON } });
    expect(fake.requests[0]!.headers.get("authorization")).toBe(AUTH);
  });

  test("an NF-e cancelled answers the cancellation XML", async () => {
    const { id } = await issueNfe(nfe(), ctx({ stepKey: "run_1:nfe" }));
    fake.authorize("nfe", id);
    expect(await cancel({ id, kind: "nfe", reason: REASON }, ctx())).toMatchObject({ status: "cancelled", xmlUrl: `${fake.url}/arquivos/nfe/${id}-can.xml` });
  });

  test("cancelling twice answers cancelled: a retried step is safe", async () => {
    const id = await authorized();
    await cancel({ id, reason: REASON }, ctx());
    expect(await cancel({ id, reason: REASON }, ctx())).toMatchObject({ status: "cancelled" });
    expect(await cancel({ id, reason: REASON }, replay())).toMatchObject({ status: "cancelled" });
  });

  test("a note not authorized is conflict", async () => {
    const { id } = await issueNfse(nfse(), ctx());
    expect((await failure(cancel({ id, reason: REASON }, ctx()), cancelContract)).code).toBe("conflict");
  });

  test("the city hall refusing (erro_cancelamento) is provider_rejected with its message", async () => {
    const id = await authorized();
    const e = await failure(cancel({ id, reason: "PRAZO EXPIRADO para esta nota" }, ctx()), cancelContract);
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("Prazo de cancelamento expirado");
  });

  test("a justificativa under 15 characters: invalid_input, nothing sent", async () => {
    const e = await failure(cancel({ id: "x", reason: "curta" }, ctx()), cancelContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unknown ref is not_found", async () => {
    expect((await failure(cancel({ id: "nope", reason: REASON }, ctx()), cancelContract)).code).toBe("not_found");
  });
});

describe("connection and failures, every node", () => {
  const calls: [string, any, (i: any, c: any) => Promise<unknown>][] = [
    ["issue-nfse", nfseContract, () => issueNfse(nfse(), ctx())],
    ["issue-nfe", nfeContract, () => issueNfe(nfe(), ctx())],
    ["get", getContract, () => get({ id: "r1" }, ctx())],
    ["cancel", cancelContract, () => cancel({ id: "r1", reason: "Pedido cancelado pelo cliente" }, ctx())],
  ];
  const run = (name: string, c: any) => {
    if (name === "issue-nfse") return issueNfse(nfse(), c);
    if (name === "issue-nfe") return issueNfe(nfe(), c);
    if (name === "get") return get({ id: "r1" }, c);
    return cancel({ id: "r1", reason: "Pedido cancelado pelo cliente" }, c);
  };

  for (const [name, contract] of calls) {
    test(`${name}: no token in the connection is unauthorized, nothing sent`, async () => {
      const e = await failure(run(name, ctx({ connections: { focusnfe: { apiBase: fake.url, ...ISSUER } } })), contract);
      expect(e.code).toBe("unauthorized");
      expect(fake.requests).toHaveLength(0);
    });
    test(`${name}: a wrong token (401) is unauthorized and the message never carries it`, async () => {
      const e = await failure(run(name, ctx({ connections: conn({ token: "wrong-token-value" }) })), contract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("wrong-token-value");
    });
    test(`${name}: 403 forbidden, 429 rate_limited, 500 upstream_unavailable, a drop upstream_unavailable`, async () => {
      for (const [status, code] of [[403, "forbidden"], [429, "rate_limited"], [500, "upstream_unavailable"], [503, "upstream_unavailable"]] as const) {
        fake.reset();
        fake.script({ path: "/v2/*", status, body: { codigo: "x", mensagem: `HTTP ${status}` } }, { path: "/v2/*/*", status, body: { codigo: "x", mensagem: `HTTP ${status}` } });
        expect((await failure(run(name, ctx()), contract)).code).toBe(code);
        expect(contract.retryable.includes(code)).toBe(code === "rate_limited" || code === "upstream_unavailable");
      }
      fake.reset();
      fake.script({ path: "/v2/*", drop: true, times: 2 }, { path: "/v2/*/*", drop: true, times: 2 });
      expect((await failure(run(name, ctx()), contract)).code).toBe("upstream_unavailable");
    });
    test(`${name}: nothing listening is upstream_unavailable`, async () => {
      expect((await failure(run(name, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), contract)).code).toBe("upstream_unavailable");
    });
  }

  describe("timeout", () => {
    const original = AbortSignal.timeout;
    let hang: ReturnType<typeof Bun.serve>;
    beforeEach(() => {
      AbortSignal.timeout = () => original.call(AbortSignal, 50);
      hang = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    });
    afterEach(() => {
      AbortSignal.timeout = original;
      hang.stop(true);
    });
    for (const [name, contract] of calls)
      test(`${name}: no answer in time is timeout, retryable (the ref makes a retry safe)`, async () => {
        const e = await failure(run(name, ctx({ connections: conn({ apiBase: `http://127.0.0.1:${hang.port}` }) })), contract);
        expect(e.code).toBe("timeout");
        expect(contract.retryable).toContain("timeout");
      });
  });

  test("the base URL: produção by default, homologação with sandbox, apiBase above both", () => {
    expect(baseUrl({ token: "t" })).toBe("https://api.focusnfe.com.br");
    expect(baseUrl({ token: "t", sandbox: true })).toBe("https://homologacao.focusnfe.com.br");
    expect(baseUrl({ token: "t", sandbox: "true" })).toBe("https://homologacao.focusnfe.com.br");
    expect(baseUrl({ token: "t", sandbox: "false" })).toBe("https://api.focusnfe.com.br");
    expect(baseUrl({ token: "t", sandbox: true, apiBase: "http://x.test/" })).toBe("http://x.test");
  });
});
