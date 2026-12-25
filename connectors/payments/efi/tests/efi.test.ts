// The efi nodes against the fake Efí Pix API: one test per behaviour their contracts promise. The fake is plain HTTP;
// the mTLS client certificate is checked by watching what the handler hands to fetch on an https base.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FAKE_PIX_KEY, startFakeEfi } from "../fake/server";
import { idFromStep, toCents, toValor } from "../nodes/v1/efi/lib/client";
import createContract from "../nodes/v1/efi/pix-create-charge/pix-create-charge.contract.json";
import createCharge from "../nodes/v1/efi/pix-create-charge/pix-create-charge";
import getContract from "../nodes/v1/efi/pix-get/pix-get.contract.json";
import getPix from "../nodes/v1/efi/pix-get/pix-get";
import refundContract from "../nodes/v1/efi/pix-refund/pix-refund.contract.json";
import refund from "../nodes/v1/efi/pix-refund/pix-refund";
import wholeContract from "../nodes/v2/efi/pix-refund/pix-refund.contract.json";
import refundV2 from "../nodes/v2/efi/pix-refund/pix-refund";
import hookContract from "../nodes/v1/efi/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/efi/verify-webhook/verify-webhook";

const fake = startFakeEfi();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const HMAC = "hmac_fake_catalog_secret";
// Not real PEMs (the catalog refuses anything shaped like a private key): the fake never asks for them on plain HTTP.
const CERT = "fake certificate pem";
const KEY = "fake private key pem";
let apiSeq = 0;
// Each test gets its own clientId, so the per-worker token kept by lib/client.ts never leaks between tests.
const clientId = () => `${FAKE_CLIENT_ID}_${apiSeq}`;
const conn = (over: Record<string, unknown> = {}) => ({ efi: { clientId: clientId(), clientSecret: FAKE_CLIENT_SECRET, certificatePem: CERT, privateKeyPem: KEY, pixKey: FAKE_PIX_KEY, apiBase: fake.url, webhookHmac: HMAC, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:pay", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const charge = (over: Record<string, unknown> = {}) => ({ amountCents: 4990, currency: "BRL" as const, method: "pix" as const, customer: { name: "Ana Souza", document: "123.456.789-09" }, description: "Pedido 42", ...over });
const api = () => fake.requests.filter((r) => r.path !== "/oauth/token");
beforeEach(() => apiSeq++);

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const secret of [FAKE_CLIENT_SECRET, btoa(`${FAKE_CLIENT_ID}:${FAKE_CLIENT_SECRET}`), HMAC, KEY, "fake_access_token"]) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

function fitsContract(out: any, schema: any) {
  if (out === null) return expect(schema.type).toContain("null");
  if (Array.isArray(out)) return out.forEach((x) => fitsContract(x, schema.items));
  if (typeof out !== "object") return;
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required ?? []) expect(out).toHaveProperty(k);
  for (const [k, v] of Object.entries(out)) fitsContract(v, schema.properties[k]);
}

// A paid charge: returns its txid and the Pix's endToEndId.
async function paid(amountCents = 10000, stepKey = `run_setup:${Math.random()}`) {
  const c = await createCharge(charge({ amountCents }), ctx({ stepKey }));
  const pix = await fake.pay(c.id);
  fake.requests.length = 0;
  return { txid: c.id, e2e: pix.endToEndId as string };
}

describe("cents and Efí's decimal strings", () => {
  test.each([
    [1, "0.01"],
    [10, "0.10"],
    [100, "1.00"],
    [4990, "49.90"],
    [123456789, "1234567.89"],
    [0, "0.00"],
  ])("%i cents is %s", (c, v) => {
    expect(toValor(c)).toBe(v);
    expect(toCents(v)).toBe(c);
  });

  test("every cent from 0 to 100 000 goes there and back exactly", () => {
    for (let c = 0; c <= 100_000; c++) if (toCents(toValor(c)) !== c) throw new Error(`${c} -> ${toValor(c)}`);
  });

  test("short decimals read right; anything else is refused", () => {
    expect(toCents("49.9")).toBe(4990);
    expect(toCents("49")).toBe(4900);
    for (const bad of ["49.999", "-1.00", "1e3", "", "abc", "0.1.2"]) expect(() => toCents(bad)).toThrow();
    for (const bad of [1.5, -1, Number.NaN, 2 ** 60]) expect(() => toValor(bad)).toThrow();
  });
});

describe("efi/pix-create-charge@1", () => {
  test("a token over Basic auth, the cob under a txid from the step key, then its QR", async () => {
    const out = await createCharge(charge(), ctx());
    const txid = idFromStep("run_1:pay");
    expect(txid).toMatch(/^[a-f0-9]{35}$/);
    expect(out).toMatchObject({ id: txid, status: "pending", provider: "efi", providerStatus: "ATIVA", method: "pix", amountCents: 4990, paidCents: 0, refundedCents: 0, currency: "BRL", endToEndId: null });
    expect(out.pix.copyPaste).toStartWith("000201");
    expect(out.pix.qrCode).toStartWith("data:image/png;base64,");
    expect(out.pix.expiresAt).toBe("2026-12-17T14:00:00.000Z");
    expect(out.pix.viewUrl).toBe(`https://fake.efipay.com.br/cob/pagar/${txid}`);
    fitsContract(out, createContract.output);

    const [tok, put, qr] = fake.requests;
    expect(tok).toMatchObject({ method: "POST", path: "/oauth/token", body: { grant_type: "client_credentials" } });
    expect(tok!.headers.get("authorization")).toBe(`Basic ${btoa(`${clientId()}:${FAKE_CLIENT_SECRET}`)}`);
    expect(put).toMatchObject({ method: "PUT", path: `/v2/cob/${txid}` });
    expect(put!.headers.get("authorization")).toMatch(/^Bearer fake_access_token_\d+$/);
    expect(put!.body).toEqual({ calendario: { expiracao: 3600 }, devedor: { cpf: "12345678909", nome: "Ana Souza" }, valor: { original: "49.90" }, chave: FAKE_PIX_KEY, solicitacaoPagador: "Pedido 42" });
    expect(qr).toMatchObject({ method: "GET", path: `/v2/loc/${fake.cobs.get(txid)!.loc.id}/qrcode` });
  });

  test("a CNPJ payer, or none; the amount converted exactly", async () => {
    await createCharge(charge({ amountCents: 123456789, customer: { name: "Loja", document: "12.345.678/0001-95" } }), ctx({ stepKey: "a" }));
    await createCharge(charge({ amountCents: 1, customer: undefined, description: undefined, expiresInSeconds: 600 }), ctx({ stepKey: "b" }));
    const puts = fake.requestsTo("/v2/cob/*", "PUT").map((r) => r.body);
    expect(puts[0]).toMatchObject({ devedor: { cnpj: "12345678000195", nome: "Loja" }, valor: { original: "1234567.89" } });
    expect(puts[1]).toEqual({ calendario: { expiracao: 600 }, valor: { original: "0.01" }, chave: FAKE_PIX_KEY });
  });

  test("the token is kept between calls; an expired one is renewed once and the call made again", async () => {
    await createCharge(charge(), ctx({ stepKey: "a" }));
    await createCharge(charge(), ctx({ stepKey: "b" }));
    expect(fake.requestsTo("/oauth/token")).toHaveLength(1);
    fake.expireTokens();
    const out = await createCharge(charge(), ctx({ stepKey: "c" }));
    expect(out.status).toBe("pending");
    expect(fake.requestsTo("/oauth/token")).toHaveLength(2);
    expect(fake.cobs.size).toBe(3);
  });

  test("an answer lost after Efí made the cob: the replay reads the txid and makes no second one", async () => {
    fake.loseNextAnswer(2); // Bun's fetch resends a PUT once on a reused connection: lose that answer too
    expect((await failure(createCharge(charge(), ctx()), createContract)).code).toBe("upstream_unavailable");
    expect(fake.cobs.size).toBe(1);
    const again = await createCharge(charge(), ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toMatchObject({ id: idFromStep("run_1:pay"), status: "pending", amountCents: 4990 });
    expect(fake.requestsTo("/v2/cob/*", "PUT").length).toBeLessThanOrEqual(2); // the first, and Bun's resend (409)
    expect(fake.requestsTo("/v2/cob/*", "GET")).toHaveLength(1); // the replay read it, and sent no PUT
    expect(fake.cobs.size).toBe(1);
  });

  test("a PUT that finds its txid taken (409) reads it back and answers it", async () => {
    const first = await createCharge(charge(), ctx());
    const again = await createCharge(charge(), ctx()); // stepStarts 1 both times: only the txid protects it
    expect(again.id).toBe(first.id);
    expect(fake.cobs.size).toBe(1);
  });

  test("a txid already naming a charge of another amount is conflict", async () => {
    await createCharge(charge(), ctx());
    expect((await failure(createCharge(charge({ amountCents: 5000 }), ctx()), createContract)).code).toBe("conflict");
    expect((await failure(createCharge(charge({ amountCents: 5000 }), ctx({ stepStarts: 2 })), createContract)).code).toBe("conflict");
  });

  test("your own txid is used as given", async () => {
    const txid = "pedido42abcdefghijklmnopqrstu";
    expect((await createCharge(charge({ txid }), ctx())).id).toBe(txid);
  });

  test("outside a run (no stepKey) the txid is random and valid", async () => {
    const out = await createCharge(charge(), ctx({ stepKey: null, stepStarts: null }));
    expect(out.id).toMatch(/^[a-f0-9]{32}$/);
  });

  test.each([
    ["card", charge({ method: "card" })],
    ["another currency", charge({ currency: "USD" })],
    ["a fractional amount", charge({ amountCents: 49.9 })],
    ["a zero amount", charge({ amountCents: 0 })],
    ["a short txid", charge({ txid: "abc" })],
    ["a long description", charge({ description: "x".repeat(141) })],
    ["a bad document", charge({ customer: { name: "Ana", document: "123" } })],
  ])("refused locally, nothing sent: %s", async (_, input) => {
    expect((await failure(createCharge(input as any, ctx()), createContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("Efí's 400 is invalid_input with its nome and mensagem", async () => {
    const e = await failure(createCharge(charge(), ctx({ connections: conn({ pixKey: "outra@chave.com" }) })), createContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toBe("chave_invalida: A chave informada não pertence ao recebedor.");
  });

  test.each([
    [403, "forbidden"],
    [404, "not_found"],
    [429, "rate_limited"],
    [500, "upstream_unavailable"],
    [503, "upstream_unavailable"],
  ])("HTTP %i on the cob is %s", async (status, code) => {
    fake.script({ path: "/v2/cob/*", method: "PUT", status, body: { nome: "x", mensagem: "scripted" } });
    expect((await failure(createCharge(charge(), ctx()), createContract)).code).toBe(code);
  });

  test("wrong client credentials are unauthorized, and the message carries none of them", async () => {
    const e = await failure(createCharge(charge(), ctx({ connections: conn({ clientSecret: "wrong_secret_value" }) })), createContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong_secret_value");
  });

  test("missing credentials, Pix key or certificate are unauthorized before anything is sent", async () => {
    for (const over of [{ clientId: undefined }, { clientSecret: undefined }, { pixKey: undefined }, { apiBase: "https://pix-h.api.efipay.com.br", certificatePem: undefined }, { apiBase: undefined, privateKeyPem: undefined }])
      expect((await failure(createCharge(charge(), ctx({ connections: conn(over) })), createContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a dropped connection and nothing listening are upstream_unavailable; no answer in time is timeout", async () => {
    fake.script({ path: "/v2/cob/*", method: "PUT", drop: true, times: 2 }); // Bun resends a PUT once
    expect((await failure(createCharge(charge(), ctx()), createContract)).code).toBe("upstream_unavailable");
    expect((await failure(createCharge(charge(), ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), createContract)).code).toBe("upstream_unavailable");
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    const real = AbortSignal.timeout;
    AbortSignal.timeout = () => real(50);
    try {
      expect((await failure(createCharge(charge(), ctx({ connections: conn({ apiBase: `http://127.0.0.1:${slow.port}` }) })), createContract)).code).toBe("timeout");
    } finally {
      AbortSignal.timeout = real;
      slow.stop(true);
    }
    expect(createContract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  });

  test("on an https base every request, the token one included, carries the client certificate (mTLS)", async () => {
    const real = globalThis.fetch;
    const seen: { url: string; tls: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: any) => {
      seen.push({ url: String(url), tls: init?.tls });
      if (String(url).endsWith("/oauth/token")) return Response.json({ access_token: "tok_mtls", token_type: "Bearer", expires_in: 3600 });
      if (init?.method === "PUT") return Response.json({ txid: idFromStep("run_1:mtls"), calendario: { criacao: "2026-12-17T13:00:00Z", expiracao: 3600 }, loc: { id: 1 }, status: "ATIVA", valor: { original: "49.90" }, chave: FAKE_PIX_KEY, pixCopiaECola: "000201" }, { status: 201 });
      return Response.json({ qrcode: "000201", imagemQrcode: "data:image/png;base64,AA==" });
    }) as any;
    try {
      await createCharge(charge(), ctx({ stepKey: "run_1:mtls", connections: conn({ apiBase: undefined, sandbox: "true", clientId: `mtls_${apiSeq}` }) }));
    } finally {
      globalThis.fetch = real;
    }
    expect(seen.map((s) => s.url)).toEqual([
      "https://pix-h.api.efipay.com.br/oauth/token",
      `https://pix-h.api.efipay.com.br/v2/cob/${idFromStep("run_1:mtls")}`,
      "https://pix-h.api.efipay.com.br/v2/loc/1/qrcode",
    ]);
    for (const s of seen) expect(s.tls).toEqual({ cert: CERT, key: KEY });
  });

  test("without sandbox the base is production", async () => {
    const real = globalThis.fetch;
    let url = "";
    globalThis.fetch = (async (u: string) => {
      url = String(u);
      throw Object.assign(new Error("stop"), { code: "ECONNREFUSED" });
    }) as any;
    try {
      await failure(createCharge(charge(), ctx({ connections: conn({ apiBase: undefined, clientId: `prod_${apiSeq}` }) })), createContract);
    } finally {
      globalThis.fetch = real;
    }
    expect(url).toBe("https://pix.api.efipay.com.br/oauth/token");
  });
});

describe("efi/pix-get@1", () => {
  test("reads a paid charge: its Pix, what was paid", async () => {
    const { txid, e2e } = await paid(4990);
    const out = await getPix({ id: txid }, ctx());
    expect(out).toMatchObject({ id: txid, status: "paid", provider: "efi", providerStatus: "CONCLUIDA", amountCents: 4990, paidCents: 4990, refundedCents: 0, endToEndId: e2e });
    expect(out.pix.qrCode).toBeNull();
    fitsContract(out, getContract.output);
    expect(api().map((r) => `${r.method} ${r.path}`)).toEqual([`GET /v2/cob/${txid}`]);
  });

  test("an unknown txid is not_found; a malformed one is invalid_input without a request", async () => {
    expect((await failure(getPix({ id: "a".repeat(30) }, ctx()), getContract)).code).toBe("not_found");
    fake.requests.length = 0;
    expect((await failure(getPix({ id: "../v2/pix" }, ctx()), getContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a removed cob is canceled", async () => {
    const c = await createCharge(charge(), ctx());
    fake.cobs.get(c.id)!.status = "REMOVIDA_PELO_USUARIO_RECEBEDOR";
    expect((await getPix({ id: c.id }, ctx())).status).toBe("canceled");
  });
});

describe("efi/pix-refund@1", () => {
  test("by txid, all of it: a devolução whose id comes from the step key", async () => {
    const { txid, e2e } = await paid(10000);
    const out = await refund({ id: txid }, ctx({ stepKey: "run_1:refund" }));
    const rid = idFromStep("run_1:refund");
    expect(out).toMatchObject({ id: txid, endToEndId: e2e, status: "refunded", provider: "efi", amountCents: 10000, refundedCents: 10000, refund: { id: rid, amountCents: 10000, status: "processing", providerStatus: "EM_PROCESSAMENTO" } });
    expect(out.refund.rtrId).toStartWith("D");
    fitsContract(out, refundContract.output);
    expect(api().map((r) => `${r.method} ${r.path}`)).toEqual([`GET /v2/cob/${txid}`, `GET /v2/pix/${e2e}`, `PUT /v2/pix/${e2e}/devolucao/${rid}`]);
    expect(api()[2]!.body).toEqual({ valor: "100.00" });
  });

  test("by endToEndId, part of it; a second step refunds the rest", async () => {
    const { txid, e2e } = await paid(10000);
    const a = await refund({ endToEndId: e2e, amountCents: 2550 }, ctx({ stepKey: "run_1:r1" }));
    expect(a).toMatchObject({ status: "partially_refunded", refundedCents: 2550, refund: { amountCents: 2550 } });
    expect(fake.requestsTo("/v2/pix/*/devolucao/*", "PUT")[0]!.body).toEqual({ valor: "25.50" });
    const b = await refund({ endToEndId: e2e }, ctx({ stepKey: "run_1:r2" }));
    expect(b).toMatchObject({ id: txid, status: "refunded", refundedCents: 10000, refund: { amountCents: 7450 } });
  });

  test("a settled refund reads as refunded", async () => {
    const { e2e } = await paid(10000);
    fake.script({ path: `/v2/pix/${e2e}/devolucao/*`, method: "PUT", status: 201, body: { id: idFromStep("run_1:pay"), rtrId: "D1", valor: "100.00", horario: { solicitacao: "x" }, status: "DEVOLVIDO" } });
    expect((await refund({ endToEndId: e2e }, ctx())).refund).toMatchObject({ status: "refunded", providerStatus: "DEVOLVIDO" });
  });

  test("above what is left is invalid_input; nothing left, or nothing paid, is conflict; nothing is sent", async () => {
    const { e2e } = await paid(10000);
    await refund({ endToEndId: e2e, amountCents: 8000 }, ctx({ stepKey: "run_1:r1" }));
    fake.requests.length = 0;
    expect((await failure(refund({ endToEndId: e2e, amountCents: 2001 }, ctx({ stepKey: "run_1:r2" })), refundContract)).code).toBe("invalid_input");
    expect(fake.requestsTo("/v2/pix/*/devolucao/*", "PUT")).toHaveLength(0);
    await refund({ endToEndId: e2e }, ctx({ stepKey: "run_1:r3" }));
    expect((await failure(refund({ endToEndId: e2e }, ctx({ stepKey: "run_1:r4" })), refundContract)).code).toBe("conflict");
    const unpaid = await createCharge(charge(), ctx({ stepKey: "run_1:unpaid" }));
    fake.requests.length = 0;
    expect((await failure(refund({ id: unpaid.id }, ctx({ stepKey: "run_1:r5" })), refundContract)).code).toBe("conflict");
    expect(fake.requestsTo("/v2/pix/*/devolucao/*", "PUT")).toHaveLength(0);
    expect(fake.pixes.get(e2e)!.devolucoes).toHaveLength(2); // r1 and r3 only
  });

  test("an answer lost after Efí took the devolução: the replay finds it by id and sends nothing", async () => {
    const { e2e } = await paid(10000);
    fake.loseNextAnswer(2); // the read of the Pix is lost too when Bun resends it: lose the PUT's answer for certain
    fake.script({ path: `/v2/pix/${e2e}`, method: "GET", status: 200, body: structuredClone(fake.pixes.get(e2e)) });
    expect((await failure(refund({ endToEndId: e2e, amountCents: 3000 }, ctx()), refundContract)).code).toBe("upstream_unavailable");
    expect(fake.pixes.get(e2e)!.devolucoes).toHaveLength(1);
    fake.requests.length = 0;
    const again = await refund({ endToEndId: e2e, amountCents: 3000 }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(again).toMatchObject({ status: "partially_refunded", refundedCents: 3000, refund: { id: idFromStep("run_1:pay"), amountCents: 3000 } });
    expect(fake.requestsTo("/v2/pix/*/devolucao/*", "PUT")).toHaveLength(0);
    expect(fake.pixes.get(e2e)!.devolucoes).toHaveLength(1);
  });

  test("a PUT that finds its id taken (409) reads the devolução back", async () => {
    const { e2e } = await paid(10000);
    const before = structuredClone(fake.pixes.get(e2e));
    await refund({ endToEndId: e2e, amountCents: 3000 }, ctx());
    fake.script({ path: `/v2/pix/${e2e}`, method: "GET", status: 200, body: before }); // a stale read: the PUT finds the id taken
    const again = await refund({ endToEndId: e2e, amountCents: 3000 }, ctx());
    expect(again.refund).toMatchObject({ id: idFromStep("run_1:pay"), amountCents: 3000 });
    expect(fake.pixes.get(e2e)!.devolucoes).toHaveLength(1);
    fake.script({ path: `/v2/pix/${e2e}`, method: "GET", status: 200, body: before });
    expect((await failure(refund({ endToEndId: e2e, amountCents: 4000 }, ctx()), refundContract)).code).toBe("conflict");
  });

  test("a refund Efí does not carry out (NAO_REALIZADO) is provider_rejected", async () => {
    const { e2e } = await paid(10000);
    expect((await failure(refund({ endToEndId: e2e, amountCents: 1 }, ctx()), refundContract)).code).toBe("provider_rejected");
  });

  test("neither id nor endToEndId, a bad amount: invalid_input without a request; an unknown Pix is not_found", async () => {
    for (const input of [{}, { endToEndId: "E1", amountCents: 0 }, { endToEndId: "E1", amountCents: 1.5 }, { id: "short" }, { endToEndId: "../x" }])
      expect((await failure(refund(input as any, ctx()), refundContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
    expect((await failure(refund({ endToEndId: "E000" }, ctx()), refundContract)).code).toBe("not_found");
  });

  test("429 and 5xx on the devolução", async () => {
    const { e2e } = await paid(10000);
    fake.script({ path: `/v2/pix/${e2e}/devolucao/*`, method: "PUT", status: 429 });
    expect((await failure(refund({ endToEndId: e2e }, ctx()), refundContract)).code).toBe("rate_limited");
    fake.script({ path: `/v2/pix/${e2e}/devolucao/*`, method: "PUT", status: 500 });
    expect((await failure(refund({ endToEndId: e2e }, ctx()), refundContract)).code).toBe("upstream_unavailable");
  });
});

describe("efi/verify-webhook@1", () => {
  const callback = (pix: object[]) => JSON.stringify({ pix });

  test("the right hmac, and each Pix read again: its true amount, not the payload's", async () => {
    const { txid, e2e } = await paid(4990);
    const out = await verifyWebhook({ headers: {}, hmac: HMAC, rawBody: callback([{ endToEndId: e2e, txid, valor: "99999.00", horario: "x" }]) }, ctx());
    expect(out).toEqual({ valid: true, confirmed: true, event: { type: "pix" }, payments: [{ id: txid, endToEndId: e2e, status: "paid", method: "pix", amountCents: 4990, paidCents: 4990, refundedCents: 0, paidAt: "2026-12-17T13:00:00.000Z" }] });
    fitsContract(out, hookContract.output);
    expect(api().map((r) => `${r.method} ${r.path}`)).toEqual([`GET /v2/pix/${e2e}`]);
  });

  test("a refund shows in the re-read; the parsed body serves as well", async () => {
    const { e2e } = await paid(10000);
    await refund({ endToEndId: e2e, amountCents: 4000 }, ctx());
    const out = await verifyWebhook({ headers: {}, hmac: HMAC, rawBody: { pix: [{ endToEndId: e2e }] } }, ctx());
    expect(out.payments[0]).toMatchObject({ status: "partially_refunded", refundedCents: 4000 });
  });

  test("the hmac forwarded as an x-efi-hmac header (any case) serves when the hmac input is absent", async () => {
    const { e2e } = await paid(4990);
    const out = await verifyWebhook({ headers: { "X-Efi-Hmac": HMAC }, rawBody: callback([{ endToEndId: e2e }]) }, ctx());
    expect(out).toMatchObject({ valid: true, confirmed: true, payments: [{ endToEndId: e2e, amountCents: 4990 }] });
  });

  test("a wrong or missing hmac is invalid_signature, none configured unauthorized, before any request", async () => {
    for (const hmac of ["wrong", null, "", HMAC.toUpperCase()])
      expect((await failure(verifyWebhook({ headers: {}, hmac, rawBody: callback([{ endToEndId: "E1" }]) }, ctx()), hookContract)).code).toBe("invalid_signature");
    for (const headers of [{ "x-efi-hmac": "wrong" }, { "x-efi-hmac": [HMAC, HMAC] }, { authorization: HMAC }])
      expect((await failure(verifyWebhook({ headers, rawBody: callback([{ endToEndId: "E1" }]) }, ctx()), hookContract)).code).toBe("invalid_signature");
    // the hmac input, when given, is the one checked: a right header does not rescue a wrong query parameter
    expect((await failure(verifyWebhook({ headers: { "x-efi-hmac": HMAC }, hmac: "wrong", rawBody: callback([{ endToEndId: "E1" }]) }, ctx()), hookContract)).code).toBe("invalid_signature");
    expect((await failure(verifyWebhook({ headers: {}, hmac: HMAC, rawBody: callback([]) }, ctx({ connections: conn({ webhookHmac: undefined }) })), hookContract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("Efí's registration test is answered with no payments", async () => {
    expect(await verifyWebhook({ headers: {}, hmac: HMAC, rawBody: JSON.stringify({ evento: "teste_webhook" }) }, ctx())).toEqual({ valid: true, confirmed: false, event: { type: "teste_webhook" }, payments: [] });
  });

  test("confirm false answers the payload as unconfirmed, with no request", async () => {
    const out = await verifyWebhook({ headers: {}, hmac: HMAC, rawBody: callback([{ endToEndId: "E1", txid: "t".repeat(30), valor: "10.50", horario: "2026-12-17T13:00:00Z" }]), confirm: false }, ctx());
    expect(out).toMatchObject({ confirmed: false, payments: [{ endToEndId: "E1", amountCents: 1050, status: "paid" }] });
    fitsContract(out, hookContract.output);
    expect(fake.requests).toHaveLength(0);
    expect((await failure(verifyWebhook({ headers: {}, hmac: HMAC, rawBody: callback([{ endToEndId: "E1", valor: "1,05" }]), confirm: false }, ctx()), hookContract)).code).toBe("invalid_input");
  });

  test("a body that is not an Efí callback is invalid_input", async () => {
    for (const payload of ["not json", "{}", callback([{ txid: "x" }]), callback([{ endToEndId: "../x" }])])
      expect((await failure(verifyWebhook({ headers: {}, hmac: HMAC, rawBody: payload }, ctx()), hookContract)).code).toBe("invalid_input");
  });

  test("a forged Pix is not_found; nothing listening is upstream_unavailable", async () => {
    expect((await failure(verifyWebhook({ headers: {}, hmac: HMAC, rawBody: callback([{ endToEndId: "E0forged" }]) }, ctx()), hookContract)).code).toBe("not_found");
    expect((await failure(verifyWebhook({ headers: {}, hmac: HMAC, rawBody: callback([{ endToEndId: "E1" }]) }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), hookContract)).code).toBe("upstream_unavailable");
  });
});

describe("efi/pix-refund@2", () => {
  async function paidOne() {
    return { id: (await paid(10000)).txid };
  }

  test("no amount and no full, as a misspelled template leaves it: refused, nothing sent", async () => {
    const one = await paidOne();
    fake.requests.length = 0;
    for (const amount of [{}, { amountCents: 1050, full: true }, { full: false }, { amountCents: null, full: true }, { amountCents: "" }, { amountCents: 0 }])
      expect((await failure(refundV2({ ...one, ...amount } as any, ctx()), wholeContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("full: true refunds all that is left", async () => {
    const out = await refundV2({ ...(await paidOne()), full: true }, ctx({ stepKey: "run_9:refund" }));
    expect(out).toMatchObject({ status: "refunded", refundedCents: 10000 });
    fitsContract(out, wholeContract.output);
  });

  test("amountCents refunds that much", async () => {
    expect(await refundV2({ ...(await paidOne()), amountCents: 1050 }, ctx({ stepKey: "run_9:refund" }))).toMatchObject({ status: "partially_refunded", refundedCents: 1050 });
  });
});

// Each node's own <name>.test.json (what `blokctl test` runs in an app, without the fake) passes here too.
describe("the <name>.test.json cases", () => {
  for (const node of ["pix-create-charge", "pix-get", "pix-refund", "verify-webhook"]) {
    const spec = require(`../nodes/v1/efi/${node}/${node}.test.json`);
    for (const c of spec.cases)
      test(`${spec.node}: ${c.name}`, async () => {
        const execute = (await import(`../nodes/v1/efi/${node}/${node}.ts`)).default;
        const run = execute(c.input, { runId: "run_1", stepKey: `run_1:${node}`, attempt: 1, stepStarts: 1, connections: c.connections ?? spec.connections });
        if (c.expect.error) expect((await run.then(() => null, (e: any) => e))?.code).toBe(c.expect.error);
        else expect(await run).toMatchObject(c.expect.output);
      });
  }
});
